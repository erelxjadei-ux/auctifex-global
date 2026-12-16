-- Payments and Pro. Only the server can write; users can read their own.
alter table public.profiles add column if not exists pro_until timestamptz;

create table if not exists public.payments (
  tx_ref text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  product text not null,
  amount numeric not null,
  credits integer not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.payments enable row level security;

drop policy if exists "view own payments" on public.payments;
create policy "view own payments" on public.payments for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
grant select, insert, update on public.payments to service_role;

-- Adds credits exactly once, even if the same payment is reported twice
create or replace function public.fulfil_payment(p_tx_ref text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.payments;
begin
  update public.payments set status = 'paid', paid_at = now()
  where tx_ref = p_tx_ref and status <> 'paid'
  returning * into p;

  if not found then
    return;
  end if;

  update public.profiles set
    credits_remaining = credits_remaining + p.credits,
    pro_until = case when p.product = 'pro'
      then greatest(coalesce(pro_until, now()), now()) + interval '30 days'
      else pro_until end
  where id = p.user_id;

  if not found then
    raise exception 'No profile for this payment';
  end if;
end;
$$;

revoke all on function public.fulfil_payment(text) from public, anon, authenticated;
grant execute on function public.fulfil_payment(text) to service_role;
