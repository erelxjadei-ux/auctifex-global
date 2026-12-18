-- W.F 63: admin upgrade. Test-payment tools, user filters, one-call user details,
-- activity feed, daily chart, delete user, announcements. Safe to run twice.

-- 1. Payments can be marked as test (left out of revenue, can be cleared later)
alter table public.payments add column if not exists test boolean not null default false;

-- 2. Users list with filters
drop function if exists public.admin_users(text, int, int);
create or replace function public.admin_users(p_q text default '', p_limit int default 30, p_offset int default 0, p_filter text default 'all')
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz,
  credits_remaining int, is_pro boolean, pro jsonb, blocked boolean)
language sql security definer set search_path = public as $$
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
         p.credits_remaining, coalesce(p.is_pro, false), coalesce(p.pro, '{}'::jsonb), coalesce(p.blocked, false)
  from auth.users u left join public.profiles p on p.id = u.id
  where (coalesce(p_q, '') = '' or u.email ilike '%' || replace(replace(replace(p_q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    and (p_filter = 'all'
      or (p_filter = 'blocked' and coalesce(p.blocked, false))
      or (p_filter = 'today' and u.created_at >= date_trunc('day', now()))
      or (p_filter = 'active' and u.last_sign_in_at >= now() - interval '7 days')
      or (p_filter = 'pro' and (coalesce(p.is_pro, false) or exists (
            select 1 from jsonb_each(coalesce(p.pro, '{}'::jsonb)) b where (b.value->>'until')::timestamptz > now()))))
  order by u.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

-- 3. One user, everything in one call (no extra Auth API needed)
create or replace function public.admin_user(p_id uuid)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'id', u.id, 'email', u.email, 'created_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at, 'confirmed', u.email_confirmed_at is not null,
    'has_profile', p.id is not null,
    'credits_remaining', coalesce(p.credits_remaining, 0),
    'is_pro', coalesce(p.is_pro, false), 'pro', coalesce(p.pro, '{}'::jsonb),
    'blocked', coalesce(p.blocked, false), 'blocked_reason', coalesce(p.blocked_reason, ''),
    'is_admin', exists (select 1 from public.admins a where a.user_id = u.id))
  from auth.users u left join public.profiles p on p.id = u.id where u.id = p_id
$$;

-- 4. Dashboard numbers (test payments are left out)
create or replace function public.admin_stats()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'users_total', (select count(*) from auth.users),
    'users_today', (select count(*) from auth.users where created_at >= date_trunc('day', now())),
    'users_active_week', (select count(*) from auth.users where last_sign_in_at >= now() - interval '7 days'),
    'paid_count', (select count(*) from public.payments where status = 'paid' and not test),
    'revenue_ngn', coalesce((select sum(amount) from public.payments where status = 'paid' and not test and coalesce(currency, 'NGN') = 'NGN'), 0),
    'revenue_usd', coalesce((select sum(amount) from public.payments where status = 'paid' and not test and currency = 'USD'), 0),
    'revenue_today_ngn', coalesce((select sum(amount) from public.payments where status = 'paid' and not test and coalesce(currency, 'NGN') = 'NGN' and paid_at >= date_trunc('day', now())), 0),
    'revenue_today_usd', coalesce((select sum(amount) from public.payments where status = 'paid' and not test and currency = 'USD' and paid_at >= date_trunc('day', now())), 0),
    'pending_payments', (select count(*) from public.payments where status = 'pending' and not test and created_at > now() - interval '2 days'),
    'test_payments', (select count(*) from public.payments where test),
    'generations_today', (select count(*) from public.usage where status = 'completed' and created_at >= date_trunc('day', now())),
    'credits_used_today', coalesce((select sum(cost) from public.usage where status = 'completed' and created_at >= date_trunc('day', now())), 0),
    'credits_outstanding', coalesce((select sum(credits_remaining) from public.profiles), 0),
    'pro_active', (select count(*) from public.profiles p where p.is_pro or exists (
        select 1 from jsonb_each(coalesce(p.pro, '{}'::jsonb)) b where (b.value->>'until')::timestamptz > now())),
    'blocked', (select count(*) from public.profiles where blocked),
    'support_unread', (select count(*) from public.support_messages where sender = 'user' and not read)
  )
$$;

-- 5. Payments list ('all', 'pending', 'paid' hide test payments' status filters; 'test' shows only those)
drop function if exists public.admin_payments(text, int);
create or replace function public.admin_payments(p_status text default 'all', p_limit int default 100)
returns table (tx_ref text, email text, product text, amount numeric, currency text, credits int,
  status text, created_at timestamptz, paid_at timestamptz, test boolean)
language sql security definer set search_path = public as $$
  select p.tx_ref, u.email::text, p.product, p.amount, coalesce(p.currency, 'NGN'), p.credits,
         p.status, p.created_at, p.paid_at, p.test
  from public.payments p left join auth.users u on u.id = p.user_id
  where case p_status when 'all' then true when 'test' then p.test else (p.status = p_status and not p.test) end
  order by p.created_at desc
  limit least(greatest(p_limit, 1), 200)
$$;

-- 6. Marks every payment made up to a moment as test. p_apply = false only counts them.
create or replace function public.admin_mark_test_payments(p_before timestamptz, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare found jsonb;
begin
  select jsonb_build_object('count', count(*),
    'total_ngn', coalesce(sum(amount) filter (where coalesce(currency, 'NGN') = 'NGN'), 0),
    'total_usd', coalesce(sum(amount) filter (where currency = 'USD'), 0))
  into found from public.payments where created_at <= p_before and not test;
  if p_apply then update public.payments set test = true where created_at <= p_before and not test; end if;
  return found;
end $$;

-- Deletes payments that are marked as test. Real ones are never touched.
create or replace function public.admin_delete_test_payments()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.payments where test;
  get diagnostics n = row_count;
  return n;
end $$;

-- 7. Chart data
create or replace function public.admin_daily(p_days int default 14)
returns table (day date, signups bigint, revenue_ngn numeric, revenue_usd numeric, generations bigint)
language sql security definer set search_path = public as $$
  select d::date,
    (select count(*) from auth.users u where u.created_at::date = d::date),
    coalesce((select sum(amount) from public.payments p where p.status = 'paid' and not p.test and coalesce(p.currency, 'NGN') = 'NGN' and p.paid_at::date = d::date), 0),
    coalesce((select sum(amount) from public.payments p where p.status = 'paid' and not p.test and p.currency = 'USD' and p.paid_at::date = d::date), 0),
    (select count(*) from public.usage x where x.status = 'completed' and x.created_at::date = d::date)
  from generate_series(current_date - (least(greatest(p_days, 1), 60) - 1), current_date, interval '1 day') d
  order by 1
$$;

-- 8. Recent use across all users
create or replace function public.admin_activity(p_limit int default 100)
returns table (email text, tool text, cost int, source text, status text, created_at timestamptz)
language sql security definer set search_path = public as $$
  select u.email::text, x.tool, x.cost, x.source, x.status, x.created_at
  from public.usage x left join auth.users u on u.id = x.user_id
  order by x.created_at desc limit least(greatest(p_limit, 1), 200)
$$;

-- 9. Delete an account and everything it owns (admins cannot be deleted)
create or replace function public.admin_delete_user(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.admins where user_id = p_id) then raise exception 'Admin accounts cannot be deleted'; end if;
  delete from auth.users where id = p_id;
  if not found then raise exception 'No such user'; end if;
end $$;

-- 10. Announcements shown as a bar at the top of the app
create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  message text not null check (char_length(message) between 1 and 300),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "Anyone can read active announcements" on public.announcements;
create policy "Anyone can read active announcements" on public.announcements for select to anon, authenticated using (active);
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;
grant select, insert, update on public.announcements to service_role;

-- 11. Only the server may run the admin helpers
revoke all on function public.admin_users(text, int, int, text), public.admin_user(uuid), public.admin_stats(),
  public.admin_payments(text, int), public.admin_mark_test_payments(timestamptz, boolean),
  public.admin_delete_test_payments(), public.admin_daily(int), public.admin_activity(int),
  public.admin_delete_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_users(text, int, int, text), public.admin_user(uuid), public.admin_stats(),
  public.admin_payments(text, int), public.admin_mark_test_payments(timestamptz, boolean),
  public.admin_delete_test_payments(), public.admin_daily(int), public.admin_activity(int),
  public.admin_delete_user(uuid) to service_role;
grant delete on public.payments to service_role;
