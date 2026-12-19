-- W.F 64: scheduled posts (platform on reminders) and linked accounts. Safe to run twice.

-- Longer text so a whole post fits
alter table public.reminders drop constraint if exists reminders_note_check;
alter table public.reminders add constraint reminders_note_check check (char_length(note) <= 3000);

-- Which platform a reminder is for
alter table public.reminders add column if not exists platform text;
alter table public.reminders drop constraint if exists reminders_platform_check;
alter table public.reminders add constraint reminders_platform_check
  check (platform is null or platform in ('x','linkedin','instagram','facebook','tiktok','threads'));

-- One shared Pro check
create or replace function public.has_post_pro(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.is_pro
        or coalesce((p.pro->'social'->>'until')::timestamptz, '-infinity') > now()
        or coalesce((p.pro->'all'->>'until')::timestamptz, '-infinity') > now()
    from public.profiles p where p.id = p_user), false);
$$;
revoke all on function public.has_post_pro(uuid) from public, anon, authenticated;

-- Linked accounts: the handle a user posts from on each platform
create table if not exists public.social_links (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('x','linkedin','instagram','facebook','tiktok','threads')),
  handle text not null check (handle ~ '^[A-Za-z0-9._-]{1,60}$'),
  updated_at timestamptz not null default now(),
  primary key (user_id, platform)
);

alter table public.social_links enable row level security;

drop policy if exists "Own links" on public.social_links;
create policy "Own links" on public.social_links
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.social_links to authenticated;

create or replace function public.check_link_plan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_post_pro(new.user_id) then
    raise exception 'LINK_PRO';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists link_plan on public.social_links;
create trigger link_plan before insert or update on public.social_links
  for each row execute function public.check_link_plan();
