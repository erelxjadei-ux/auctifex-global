-- W.F 99: new prices for Bio Optimizer Pro and Client Tracker Pro. Safe to run twice.
insert into public.prices (key, ngn, usd) values ('bio', 4000, 2.85), ('clients', 3000, 2.15)
on conflict (key) do update set ngn = excluded.ngn, usd = excluded.usd, updated_at = now();
