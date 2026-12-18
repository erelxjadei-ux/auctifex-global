-- Post reminders, for Social Media Pro, All-tools Pro and unlimited accounts. Safe to run twice.
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  note text not null default '' check (char_length(note) <= 1000),
  remind_at timestamptz not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.reminders enable row level security;

drop policy if exists "Own reminders" on public.reminders;
create policy "Own reminders" on public.reminders
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.reminders to authenticated;

create or replace function public.check_reminder_plan()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  -- Marking a reminder done or moving it needs no plan check
  if tg_op = 'UPDATE' and new.remind_at = old.remind_at and new.title = old.title then
    return new;
  end if;

  select * into p from public.profiles where id = new.user_id;
  if not found
     or not (p.is_pro
       or coalesce((p.pro->'social'->>'until')::timestamptz, '-infinity') > now()
       or coalesce((p.pro->'all'->>'until')::timestamptz, '-infinity') > now()) then
    raise exception 'REMINDER_PRO';
  end if;

  if (select count(*) from public.reminders
      where user_id = new.user_id and not done and id <> new.id) >= 50 then
    raise exception 'REMINDER_LIMIT';
  end if;
  return new;
end $$;

drop trigger if exists reminder_plan on public.reminders;
create trigger reminder_plan before insert or update on public.reminders
  for each row execute function public.check_reminder_plan();
