# AUCTIFEX Global

AI content tools (social media, bios, proposals) and a client tracker.

- Frontend: `index.html`, `style.css`, `app.js` (GitHub Pages)
- Backend: Supabase, with the Edge Function in `supabase/functions/Generate-/`

Secrets live in Supabase Edge Function Secrets and are never committed.
Changes to the Edge Function must also be deployed in Supabase.

Database tables for clients and saved results: run `supabase/migrations/20261216_clients_and_history.sql` in the Supabase SQL Editor.

Payments: run `supabase/migrations/20261216_payments.sql`, then deploy `supabase/functions/payments/` with "Verify JWT" off.
The payments function is deployed under the address `bright-worker`.

Plans, credit costs and business profiles: run `supabase/migrations/20261216_upgrade.sql`, then redeploy both functions.
\nDollar prices, 10 starting credits and the free first rewrite: run `supabase/migrations/20261217_usd_and_credits.sql`, then redeploy both functions.\n
Post reminders: run `supabase/migrations/20261218_reminders.sql`.
