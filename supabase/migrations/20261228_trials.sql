-- W.F 102: 5 free tries of each writing tool (Social, Bio, Proposal), on top of the 10 starter credits.
-- Clips has no free tries: it uses credits (the 10 starter credits cover a 10-minute video).
-- A try that fails is given back (the usage row is marked refunded and no longer counts). Safe to run twice.
drop function if exists public.spend_credits(uuid, uuid, text, int, uuid);
create or replace function public.spend_credits(
  p_request uuid, p_user uuid, p_tool text, p_cost int, p_refine uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; s text; src text; stale uuid; used int;
begin
  if p_tool not in ('social', 'bio', 'proposal', 'clips')
     or p_cost < 1 or p_cost > (case when p_tool = 'clips' then 60 else 3 end) then
    raise exception 'Bad request';
  end if;

  for stale in select request_id from public.usage
    where user_id = p_user and status = 'reserved' and created_at < now() - interval '5 minutes'
  loop
    perform public.refund_spend(stale);
  end loop;

  select * into p from public.profiles where id = p_user for update;
  if not found then raise exception 'No profile'; end if;

  if p_refine is not null and p_tool <> 'clips' then
    update public.usage set free_used = true
    where request_id = p_refine and user_id = p_user and status = 'completed'
      and refine_of is null and not free_used;
    if found then
      insert into public.usage (request_id, user_id, tool, cost, source, refine_of)
      values (p_request, p_user, p_tool, 0, 'free', p_refine);
      return jsonb_build_object('allowed', true, 'free', true);
    end if;
  end if;

  -- Free tries: 5 per writing tool, before any credits or plan are touched
  if p_tool <> 'clips' then
    select count(*) into used from public.usage
    where user_id = p_user and tool = p_tool and source = 'trial' and status in ('reserved', 'completed');
    if used < 5 then
      insert into public.usage (request_id, user_id, tool, cost, source, refine_of)
      values (p_request, p_user, p_tool, 0, 'trial', p_refine);
      return jsonb_build_object('allowed', true, 'trial', true, 'trial_left', 4 - used);
    end if;
  end if;

  if p.is_pro and p_tool <> 'clips' then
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

revoke all on function public.spend_credits(uuid, uuid, text, int, uuid) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, uuid, text, int, uuid) to service_role;
