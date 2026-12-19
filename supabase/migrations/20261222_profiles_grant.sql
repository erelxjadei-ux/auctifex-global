-- The server functions (Generate-, payments, admin) read and change profiles with the service role.
-- That role had no permission on this table, which made admin "Save changes" fail and
-- silently skipped the blocked-account check. Safe to run twice.
grant select, update on public.profiles to service_role;
