-- Dollar payments, 10 starting credits, and one free rewrite per result. Safe to run twice.
alter table public.payments add column if not exists currency text not null default 'NGN';

-- New accounts start with 10 credits, whatever the sign-up code sets
alter table public.profiles alter column credits_remaining set default 10;
create or replace function public.starter_credits()
returns trigger language plpgsql set search_path = public as $$
begin
  new.credits_remaining := 10;
  return new;
end $$;
drop trigger if exists starter_credits on public.profiles;
create trigger starter_credits before insert on public.profiles
  for each row execute function public.starter_credits();

alter table public.usage add column if not exists refine_of uuid;
alter table public.usage add column if not exists free_used boolean not null default false;

create or replace function public.refund_spend(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u public.usage;
begin
  update public.usage set status = 'refunded'
  where request_id = p_request and status = 'reserved' returning * into u;
  if not found then return; end if;

  if u.source = 'free' then
    update public.usage set free_used = false where request_id = u.refine_of;
  elsif u.source = 'credits' then
    update public.profiles set credits_remaining = credits_remaining + u.cost where id = u.user_id;
  elsif u.source <> 'unlimited' then
    update public.profiles set pro = jsonb_set(pro, array[u.source, 'credits'],
      to_jsonb(coalesce((pro->u.source->>'credits')::int, 0) + u.cost))
    where id = u.user_id and pro ? u.source;
  end if;
end $$;

-- p_refine is the result being changed: its first change costs nothing
drop function if exists public.spend_credits(uuid, uuid, text, int);
create or replace function public.spend_credits(
  p_request uuid, p_user uuid, p_tool text, p_cost int, p_refine uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; s text; src text; stale uuid;
begin
  if p_cost < 1 or p_cost > 3 or p_tool not in ('social', 'bio', 'proposal') then
    raise exception 'Bad request';
  end if;

  -- Give back credits from requests that died before finishing
  for stale in select request_id from public.usage
    where user_id = p_user and status = 'reserved' and created_at < now() - interval '5 minutes'
  loop
    perform public.refund_spend(stale);
  end loop;

  select * into p from public.profiles where id = p_user for update;
  if not found then raise exception 'No profile'; end if;

  if p_refine is not null then
    update public.usage set free_used = true
    where request_id = p_refine and user_id = p_user and status = 'completed'
      and refine_of is null and not free_used;
    if found then
      insert into public.usage (request_id, user_id, tool, cost, source, refine_of)
      values (p_request, p_user, p_tool, 0, 'free', p_refine);
      return jsonb_build_object('allowed', true, 'free', true);
    end if;
  end if;

  if p.is_pro then
    src := 'unlimited';
  else
    foreach s in array array[p_tool, 'all'] loop
      if (p.pro->s->>'until')::timestamptz > now() and (p.pro->s->>'credits')::int >= p_cost then
        src := s;
        update public.profiles set pro = jsonb_set(pro, array[s, 'credits'],
          to_jsonb((pro->s->>'credits')::int - p_cost)) where id = p_user;
        exit;
      end if;
    end loop;

    if src is null and p.credits_remaining >= p_cost then
      src := 'credits';
      update public.profiles set credits_remaining = credits_remaining - p_cost where id = p_user;
    end if;
  end if;

  if src is null then return jsonb_build_object('allowed', false); end if;

  insert into public.usage (request_id, user_id, tool, cost, source, refine_of)
  values (p_request, p_user, p_tool, p_cost, src, p_refine);
  return jsonb_build_object('allowed', true);
end $$;

revoke all on function public.spend_credits(uuid, uuid, text, int, uuid), public.refund_spend(uuid),
  public.starter_credits() from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, uuid, text, int, uuid), public.refund_spend(uuid)
  to service_role;
