# AUCTIFEX Clips server (W.F 75)
Cuts a clip from a video. Deploy on Railway with Root Directory `clips-server`.
Variable needed: `CLIPS_API_KEY` (any long random text; the Supabase function sends it as `x-api-key`).

POST /cut  `{ "url": "https://.../video.mp4", "start": 12, "end": 60, "vertical": false }` -> mp4
GET /health
Limits: https links only, 1.5 GB source, clip max 3 minutes, 2 jobs at once.
