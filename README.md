# AUCTIFEX Global

AI content tools (social media, bios, proposals) and a client tracker.

- Frontend: `index.html`, `style.css`, `app.js` (GitHub Pages)
- Backend: Supabase, with the Edge Function in `supabase/functions/Generate-/`

Secrets live in Supabase Edge Function Secrets and are never committed.
Changes to the Edge Function must also be deployed in Supabase.
