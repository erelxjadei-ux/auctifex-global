-- Users may read their profile but never change it (credits and plan are server-only).
drop policy if exists "Users can update own profile" on public.profiles;
revoke insert, update, delete on public.profiles from anon, authenticated;
