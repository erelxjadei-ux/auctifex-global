-- W.F 100 and 101: new credit packs, Clips Pro plan, new All-tools price, and rollover of unused plan credits.
-- Safe to run twice.
insert into public.prices (key, ngn, usd) values
  ('pack500', 18900, 13.5), ('pack1000', 33600, 24), ('clips', 7000, 5),
  ('all', 14500, 10.35), ('bio', 4000, 2.85), ('clients', 3000, 2.15)
on conflict (key) do update set ngn = excluded.ngn, usd = excluded.usd, updated_at = now();

-- Adds the purchase exactly once. A plan bought again keeps its unused credits:
--   still active: all unused credits stay and 30 days are added to the end date;
--   already ended: unused credits carry over, up to one full allowance of the plan.
create or replace function public.fulfil_payment(p_tx_ref text)
returns void language plpgsql security definer set search_path = public as $$
declare p public.payments; old jsonb; left_over int := 0; ends timestamptz; old_credits int;
begin
  update public.payments set status = 'paid', paid_at = now()
  where tx_ref = p_tx_ref and status <> 'paid' returning * into p;
  if not found then return; end if;

  select pro->p.product into old from public.profiles where id = p.user_id for update;
  if not found then raise exception 'No profile for this payment'; end if;

  if p.product in ('social', 'bio', 'proposal', 'clients', 'all', 'clips') then
    ends := now();
    old_credits := coalesce((old->>'credits')::int, 0);
    if (old->>'until')::timestamptz > now() then
      ends := (old->>'until')::timestamptz;
      left_over := old_credits;
    else
      left_over := least(old_credits, p.credits);
    end if;
    update public.profiles set pro = pro || jsonb_build_object(p.product,
      jsonb_build_object('until', ends + interval '30 days', 'credits', left_over + p.credits))
    where id = p.user_id;
  else
    update public.profiles set credits_remaining = credits_remaining + p.credits where id = p.user_id;
  end if;
end $$;

revoke all on function public.fulfil_payment(text) from public, anon, authenticated;
grant execute on function public.fulfil_payment(text) to service_role;
