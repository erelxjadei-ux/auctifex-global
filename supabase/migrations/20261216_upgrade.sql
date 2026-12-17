-- Pro plans, credit costs, business profile, client upgrades. Safe to run twice.
alter table public.profiles add column if not exists pro jsonb not null default '{}';

create table if not exists public.usage (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tool text not null,
  cost integer not null,
  source text not null,
  status text not null default 'reserved',
  created_at timestamptz not null default now()
);
alter table public.usage enable row level security;
revoke all on public.usage from anon, authenticated;
grant select, insert, update on public.usage to service_role;

create or replace function public.refund_spend(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u public.usage;
begin
  update public.usage set status = 'refunded'
  where request_id = p_request and status = 'reserved' returning * into u;
  if not found then return; end if;

  if u.source = 'credits' then
    update public.profiles set credits_remaining = credits_remaining + u.cost where id = u.user_id;
  elsif u.source <> 'unlimited' then
    update public.profiles set pro = jsonb_set(pro, array[u.source, 'credits'],
      to_jsonb(coalesce((pro->u.source->>'credits')::int, 0) + u.cost))
    where id = u.user_id and pro ? u.source;
  end if;
end $$;

-- Takes credits from the tool's Pro, then all-tools Pro, then bought or free credits
create or replace function public.spend_credits(p_request uuid, p_user uuid, p_tool text, p_cost int)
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

  insert into public.usage (request_id, user_id, tool, cost, source)
  values (p_request, p_user, p_tool, p_cost, src);
  return jsonb_build_object('allowed', true);
end $$;

create or replace function public.finish_spend(p_request uuid)
returns void language sql security definer set search_path = public as $$
  update public.usage set status = 'completed' where request_id = p_request and status = 'reserved';
$$;

create or replace function public.fulfil_payment(p_tx_ref text)
returns void language plpgsql security definer set search_path = public as $$
declare p public.payments; old jsonb; left_over int := 0; ends timestamptz;
begin
  update public.payments set status = 'paid', paid_at = now()
  where tx_ref = p_tx_ref and status <> 'paid' returning * into p;
  if not found then return; end if;

  select pro->p.product into old from public.profiles where id = p.user_id for update;
  if not found then raise exception 'No profile for this payment'; end if;

  if p.product in ('social', 'bio', 'proposal', 'clients', 'all') then
    ends := now();
    if (old->>'until')::timestamptz > now() then
      ends := (old->>'until')::timestamptz;
      left_over := coalesce((old->>'credits')::int, 0);
    end if;
    update public.profiles set pro = pro || jsonb_build_object(p.product,
      jsonb_build_object('until', ends + interval '30 days', 'credits', left_over + p.credits))
    where id = p.user_id;
  else
    update public.profiles set credits_remaining = credits_remaining + p.credits where id = p.user_id;
  end if;
end $$;

revoke all on function public.spend_credits(uuid, uuid, text, int), public.refund_spend(uuid),
  public.finish_spend(uuid), public.fulfil_payment(text) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, uuid, text, int), public.refund_spend(uuid),
  public.finish_spend(uuid), public.fulfil_payment(text) to service_role;

-- Business profile
create table if not exists public.business_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  name text check (char_length(name) <= 100),
  about text check (char_length(about) <= 1000),
  services text check (char_length(services) <= 1000),
  prices text check (char_length(prices) <= 1000),
  contact text check (char_length(contact) <= 200)
);
alter table public.business_profiles enable row level security;
drop policy if exists "own business profile" on public.business_profiles;
create policy "own business profile" on public.business_profiles for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.business_profiles from anon;
grant select, insert, update on public.business_profiles to authenticated;

-- Client Tracker: editing, follow-up dates, free limit of 5 clients
alter table public.clients add column if not exists follow_up date;
grant update on public.clients to authenticated;

create or replace function public.check_client_plan()
returns trigger language plpgsql security definer set search_path = public as $$
declare has_pro boolean;
begin
  select coalesce(is_pro, false)
      or coalesce((pro->'clients'->>'until')::timestamptz > now(), false)
      or coalesce((pro->'all'->>'until')::timestamptz > now(), false)
    into has_pro from public.profiles where id = new.user_id for update;

  if coalesce(has_pro, false) then return new; end if;

  if tg_op = 'INSERT' then
    if (select count(*) from public.clients where user_id = new.user_id) >= 5 then
      raise exception 'CLIENT_LIMIT';
    end if;
    if new.follow_up is not null then raise exception 'FOLLOW_UP_PRO'; end if;
  elsif new.follow_up is not null and new.follow_up is distinct from old.follow_up then
    raise exception 'FOLLOW_UP_PRO';
  end if;
  return new;
end $$;

drop trigger if exists client_plan on public.clients;
create trigger client_plan before insert or update on public.clients
  for each row execute function public.check_client_plan();

-- So that deleting an account also deletes its rows
do $$
declare c record;
begin
  for c in
    select con.conname, con.conrelid::regclass as tbl, pg_get_constraintdef(con.oid) as def
    from pg_constraint con
    join pg_class r on r.oid = con.conrelid
    join pg_namespace n on n.oid = r.relnamespace
    where con.contype = 'f' and n.nspname = 'public' and con.confdeltype <> 'c'
      and con.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
      and pg_get_constraintdef(con.oid) not like '%ON DELETE%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    execute format('alter table %s add constraint %I %s on delete cascade', c.tbl, c.conname, c.def);
  end loop;
end $$;
