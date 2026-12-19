-- Several accounts on the same platform (up to 5 each, 20 in all). Safe to run twice.
alter table public.social_links add column if not exists id uuid not null default gen_random_uuid();

alter table public.social_links drop constraint if exists social_links_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.social_links'::regclass and contype = 'p') then
    alter table public.social_links add constraint social_links_id_pkey primary key (id);
  end if;
end $$;

-- The same handle cannot be added twice on one platform
create unique index if not exists social_links_unique
  on public.social_links (user_id, platform, lower(handle));

create or replace function public.check_link_plan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_post_pro(new.user_id) then
    raise exception 'LINK_PRO';
  end if;
  if tg_op = 'INSERT' and (
       (select count(*) from public.social_links where user_id = new.user_id and platform = new.platform) >= 5
    or (select count(*) from public.social_links where user_id = new.user_id) >= 20) then
    raise exception 'LINK_LIMIT';
  end if;
  new.updated_at := now();
  return new;
end $$;
