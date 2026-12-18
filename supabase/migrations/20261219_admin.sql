-- W.F 62: admin area, live prices, support messages, blocking. Safe to run twice.

-- 1. Who may use the admin. Only the server reads or writes this table.
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'owner',
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant select on public.admins to service_role;

-- The owner must already have an account in the app with this email
insert into public.admins (user_id, email, role)
select id, email, 'owner' from auth.users where lower(email) = 'erelxjadei@gmail.com'
on conflict (user_id) do nothing;

-- 2. Every admin action is written here
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  admin_id uuid,
  action text not null,
  target text,
  details jsonb not null default '{}',
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select, insert on public.audit_log to service_role;
create index if not exists audit_log_recent on public.audit_log (created_at desc);

-- 3. Blocking
alter table public.profiles add column if not exists blocked boolean not null default false;
alter table public.profiles add column if not exists blocked_reason text;

-- 4. Prices. Anyone may read them (they are shown on the site); only the server changes them.
create table if not exists public.prices (
  key text primary key,
  ngn numeric not null check (ngn > 0),
  usd numeric not null check (usd > 0),
  updated_at timestamptz not null default now()
);
alter table public.prices enable row level security;
drop policy if exists "Anyone can read prices" on public.prices;
create policy "Anyone can read prices" on public.prices for select to anon, authenticated using (true);
revoke all on public.prices from anon, authenticated;
grant select on public.prices to anon, authenticated;
grant select, insert, update on public.prices to service_role;

insert into public.prices (key, ngn, usd) values
  ('pack100', 4200, 3), ('social', 5600, 4), ('bio', 5600, 4), ('proposal', 5600, 4),
  ('clients', 5600, 4), ('all', 16800, 12), ('credit', 42, 0.03)
on conflict (key) do nothing;

-- 5. Messages between a user and support
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender text not null default 'user' check (sender in ('user', 'admin')),
  body text not null check (char_length(body) between 1 and 2000),
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists support_messages_user on public.support_messages (user_id, created_at);
alter table public.support_messages enable row level security;
drop policy if exists "Read own support messages" on public.support_messages;
create policy "Read own support messages" on public.support_messages
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "Send own support message" on public.support_messages;
create policy "Send own support message" on public.support_messages
  for insert to authenticated with check (user_id = auth.uid() and sender = 'user' and read = false);
revoke all on public.support_messages from anon, authenticated;
grant select, insert on public.support_messages to authenticated;
grant select, insert, update on public.support_messages to service_role;

create or replace function public.limit_support_messages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sender = 'user' and (select count(*) from public.support_messages
      where user_id = new.user_id and sender = 'user' and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'SUPPORT_LIMIT';
  end if;
  return new;
end $$;
drop trigger if exists support_limit on public.support_messages;
create trigger support_limit before insert on public.support_messages
  for each row execute function public.limit_support_messages();

-- 6. Admin helpers. Only the server (service role) may run these.
create or replace function public.admin_users(p_q text default '', p_limit int default 30, p_offset int default 0)
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz,
  credits_remaining int, is_pro boolean, pro jsonb, blocked boolean)
language sql security definer set search_path = public as $$
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
         p.credits_remaining, coalesce(p.is_pro, false), coalesce(p.pro, '{}'::jsonb), coalesce(p.blocked, false)
  from auth.users u left join public.profiles p on p.id = u.id
  where coalesce(p_q, '') = '' or u.email ilike '%' || replace(replace(replace(p_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by u.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

create or replace function public.admin_stats()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'users_total', (select count(*) from auth.users),
    'users_today', (select count(*) from auth.users where created_at >= date_trunc('day', now())),
    'paid_count', (select count(*) from public.payments where status = 'paid'),
    'revenue_ngn', coalesce((select sum(amount) from public.payments where status = 'paid' and coalesce(currency, 'NGN') = 'NGN'), 0),
    'revenue_usd', coalesce((select sum(amount) from public.payments where status = 'paid' and currency = 'USD'), 0),
    'revenue_today_ngn', coalesce((select sum(amount) from public.payments where status = 'paid' and coalesce(currency, 'NGN') = 'NGN' and paid_at >= date_trunc('day', now())), 0),
    'revenue_today_usd', coalesce((select sum(amount) from public.payments where status = 'paid' and currency = 'USD' and paid_at >= date_trunc('day', now())), 0),
    'pending_payments', (select count(*) from public.payments where status = 'pending' and created_at > now() - interval '2 days'),
    'generations_today', (select count(*) from public.usage where status = 'completed' and created_at >= date_trunc('day', now())),
    'credits_used_today', coalesce((select sum(cost) from public.usage where status = 'completed' and created_at >= date_trunc('day', now())), 0),
    'credits_outstanding', coalesce((select sum(credits_remaining) from public.profiles), 0),
    'pro_active', (select count(*) from public.profiles p where p.is_pro or exists (
        select 1 from jsonb_each(p.pro) b where (b.value->>'until')::timestamptz > now())),
    'blocked', (select count(*) from public.profiles where blocked),
    'support_unread', (select count(*) from public.support_messages where sender = 'user' and not read)
  )
$$;

create or replace function public.admin_payments(p_status text default 'all', p_limit int default 100)
returns table (tx_ref text, email text, product text, amount numeric, currency text, credits int,
  status text, created_at timestamptz, paid_at timestamptz)
language sql security definer set search_path = public as $$
  select p.tx_ref, u.email::text, p.product, p.amount, coalesce(p.currency, 'NGN'), p.credits,
         p.status, p.created_at, p.paid_at
  from public.payments p left join auth.users u on u.id = p.user_id
  where p_status = 'all' or p.status = p_status
  order by p.created_at desc
  limit least(greatest(p_limit, 1), 200)
$$;

create or replace function public.admin_support_threads()
returns table (user_id uuid, email text, last_body text, last_sender text, last_at timestamptz, unread bigint)
language sql security definer set search_path = public as $$
  select m.user_id, u.email::text, m.body, m.sender, m.created_at,
         (select count(*) from public.support_messages x where x.user_id = m.user_id and x.sender = 'user' and not x.read)
  from (select distinct on (user_id) * from public.support_messages order by user_id, created_at desc) m
  left join auth.users u on u.id = m.user_id
  order by m.created_at desc
  limit 100
$$;

-- Adds to, or sets, a user's bought credits. Never goes below 0.
create or replace function public.admin_adjust_credits(p_user uuid, p_amount int, p_set boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare result int;
begin
  if p_set and (p_amount < 0 or p_amount > 1000000) then raise exception 'Bad amount'; end if;
  if not p_set and (p_amount = 0 or abs(p_amount) > 1000000) then raise exception 'Bad amount'; end if;
  update public.profiles
  set credits_remaining = case when p_set then p_amount else greatest(0, credits_remaining + p_amount) end
  where id = p_user returning credits_remaining into result;
  if not found then raise exception 'No such user'; end if;
  return result;
end $$;

-- Gives a Pro plan for p_days days, stacking on any plan that is still running
create or replace function public.admin_grant_plan(p_user uuid, p_plan text, p_days int, p_credits int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare old jsonb; ends timestamptz := now(); left_over int := 0; bucket jsonb;
begin
  if p_plan not in ('social', 'bio', 'proposal', 'clients', 'all') or p_days < 1 or p_days > 365
     or p_credits < 0 or p_credits > 100000 then raise exception 'Bad request'; end if;
  select pro->p_plan into old from public.profiles where id = p_user for update;
  if not found then raise exception 'No such user'; end if;
  if (old->>'until')::timestamptz > now() then
    ends := (old->>'until')::timestamptz;
    left_over := coalesce((old->>'credits')::int, 0);
  end if;
  bucket := jsonb_build_object('until', ends + make_interval(days => p_days), 'credits', left_over + p_credits);
  update public.profiles set pro = pro || jsonb_build_object(p_plan, bucket) where id = p_user;
  return bucket;
end $$;

create or replace function public.admin_remove_plan(p_user uuid, p_plan text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_plan not in ('social', 'bio', 'proposal', 'clients', 'all') then raise exception 'Bad request'; end if;
  update public.profiles set pro = pro - p_plan where id = p_user;
  if not found then raise exception 'No such user'; end if;
end $$;

revoke all on function public.admin_users(text, int, int), public.admin_stats(),
  public.admin_payments(text, int), public.admin_support_threads(),
  public.admin_adjust_credits(uuid, int, boolean), public.admin_grant_plan(uuid, text, int, int),
  public.admin_remove_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_users(text, int, int), public.admin_stats(),
  public.admin_payments(text, int), public.admin_support_threads(),
  public.admin_adjust_credits(uuid, int, boolean), public.admin_grant_plan(uuid, text, int, int),
  public.admin_remove_plan(uuid, text) to service_role;
