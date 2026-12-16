-- Private client list and saved results. Each user can only reach their own rows.
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) <= 100),
  service text not null check (char_length(service) <= 150),
  category text check (char_length(category) <= 100),
  status text not null check (char_length(status) <= 30),
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.saved_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  content text not null check (char_length(content) <= 30000),
  sources jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.clients enable row level security;
alter table public.saved_results enable row level security;

drop policy if exists "own clients" on public.clients;
create policy "own clients" on public.clients for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own results" on public.saved_results;
create policy "own results" on public.saved_results for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.clients, public.saved_results from anon;
grant select, insert, delete on public.clients, public.saved_results to authenticated;
