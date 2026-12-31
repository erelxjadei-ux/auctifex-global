import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const send = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function directLink(raw: string): string {
  const u = new URL(raw);
  if (u.hostname.endsWith("drive.google.com")) {
    const id = u.pathname.match(/\/d\/([\w-]+)/)?.[1] || u.searchParams.get("id");
    if (id) return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  }
  if (u.hostname.endsWith("dropbox.com")) {
    u.hostname = "dl.dropboxusercontent.com";
    u.searchParams.delete("dl");
    return u.toString();
  }
  return u.toString();
}

// Phone uploads go straight from the phone to Cloudflare R2 using short-lived signed links
const R2_ACCOUNT = (Deno.env.get("R2_ACCOUNT_ID") || "").match(/[0-9a-f]{32}/i)?.[0] || "";
const R2_BUCKET = (Deno.env.get("R2_BUCKET") || "").trim();
const R2_KEY = Deno.env.get("R2_ACCESS_KEY_ID") || "";
const R2_SECRET = Deno.env.get("R2_SECRET_ACCESS_KEY") || "";
const r2Ready = Boolean(R2_ACCOUNT && R2_BUCKET && R2_KEY && R2_SECRET);
const MAX_UPLOADS_PER_DAY = 5;
const UPLOAD_KEY = /^u\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|mov|webm|mkv|m4v)$/;
const PHOTO_KEY = /^u\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const VOICE_KEY = /^u\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webm|m4a|mp3|ogg|wav)$/;
const MAX_PHOTOS_PER_DAY = 120;
async function r2Url(method: "GET" | "PUT" | "DELETE", key: string, seconds: number): Promise<string> {
  const client = new AwsClient({ accessKeyId: R2_KEY, secretAccessKey: R2_SECRET, service: "s3", region: "auto" });
  const target = `https://${R2_ACCOUNT}.r2.cloudflarestorage.com/${R2_BUCKET}/${key}?X-Amz-Expires=${seconds}`;
  return (await client.sign(new Request(target, { method }), { aws: { signQuery: true } })).url;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return send({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const serviceKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"];
    const server = (Deno.env.get("CLIPS_SERVER_URL") || "").replace(/\/+$/, "");
    const key = Deno.env.get("CLIPS_API_KEY") || "";
    if (!url || !anon || !serviceKey || !server || !key) return send({ error: "Clips is not set up yet." }, 503);

    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return send({ error: "Authentication required." }, 401);
    const { data: who, error: whoError } = await createClient(url, anon, { auth: { persistSession: false } })
      .auth.getUser(auth.substring(7));
    if (whoError || !who.user) return send({ error: "Invalid login session." }, 401);
    const userId = who.user.id;

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: account } = await admin.from("profiles")
      .select("blocked, credits_remaining, pro, is_pro").eq("id", userId).maybeSingle();
    if (!account) return send({ error: "No account found." }, 403);
    if (account.blocked) return send({ error: "This account is blocked. Contact support." }, 403);

    const body = await req.json();
    const action = String(body.action || "start");
    const hdr = { "Content-Type": "application/json", "x-api-key": key };
    const now = Date.now();
    const planCredits = Math.max(0, ...["clips", "all"].map((k) =>
      account.pro?.[k] && new Date(account.pro[k].until).getTime() > now ? Number(account.pro[k].credits) || 0 : 0));
    const available = Math.max(account.credits_remaining || 0, planCredits);

    // ---- Progress, results and the finished file: always checked against the owner ----
    if (action === "status" || action === "file") {
      const jobId = String(body.jobId || "");
      if (!/^[0-9a-f-]{36}$/.test(jobId)) return send({ error: "Bad job." }, 400);
      const r = await fetch(`${server}/job/${jobId}`, { headers: { "x-api-key": key } });
      const job = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: job.error || "That job was not found. It may have expired." }, 404);
      if (job.owner !== userId) return send({ error: "That job was not found." }, 404);

      if (action === "file") {
        const f = await fetch(`${server}/job/${jobId}/file`, { headers: { "x-api-key": key } });
        if (!f.ok) return send({ error: "The clip is not ready." }, 400);
        return new Response(f.body, { headers: { ...cors, "Content-Type": "video/mp4" } });
      }

      const out: Record<string, unknown> = { status: job.status, percent: job.percent, stage: job.stage };
      if (job.status === "error") return send({ ...out, error: job.error || "Something went wrong." });
      if (job.status !== "done") return send(out);

      // Photo clips and AI storyboards: 1 credit each, charged once when they finish
      if (job.type === "photos" || job.type === "story") {
        if (job.type === "story" && !job.result) return send(out);
        if (!job.charged) {
          const { data: spend, error: spendError } = await admin.rpc("spend_credits", {
            p_request: jobId, p_user: userId, p_tool: "clips", p_cost: 1,
          });
          if (spendError) {
            const { data: done } = await admin.from("usage").select("cost").eq("request_id", jobId).eq("user_id", userId).maybeSingle();
            if (!done) return send({ status: "running", percent: 99, stage: "Finishing" });
          } else if (!spend?.allowed) {
            return send({ ...out, status: "error", error: "Not enough credits. This needs 1." });
          } else {
            await admin.rpc("finish_spend", { p_request: jobId });
          }
          await fetch(`${server}/job/${jobId}/charged`, { method: "POST", headers: hdr, body: JSON.stringify({ cost: 1 }) });
        }
        return send({ ...out, success: true, cost: 1, ...(job.type === "story" ? { story: job.result } : {}) });
      }

      // Finished moments: charge once (the job id doubles as the credit request id)
      if (job.result) {
        if (!job.charged) {
          const mins = Math.max(1, Math.min(60, Number(job.result.minutes) || 1));
          const cost = job.more ? Math.max(1, Math.ceil(mins / 10)) : mins; // "Find more clips" is 1 credit per 10 minutes
          const { data: spend, error: spendError } = await admin.rpc("spend_credits", {
            p_request: jobId, p_user: userId, p_tool: "clips", p_cost: cost,
          });
          let paid = cost;
          if (spendError) {
            // The job id can only be charged once. If it already was, carry on; otherwise another check is charging right now.
            const { data: done } = await admin.from("usage").select("cost").eq("request_id", jobId).eq("user_id", userId).maybeSingle();
            if (!done) return send({ status: "running", percent: 99, stage: "Finishing" });
            paid = Number(done.cost) || cost;
          } else if (!spend?.allowed) {
            return send({ ...out, status: "error", error: `Not enough credits. This video needs ${cost}.` });
          } else {
            await admin.rpc("finish_spend", { p_request: jobId });
          }
          await fetch(`${server}/job/${jobId}/charged`, { method: "POST", headers: hdr, body: JSON.stringify({ cost: paid }) });
          job.cost = paid;
        }
        return send({ ...out, success: true, cost: job.cost, minutes: job.result.minutes, duration: job.result.duration, moments: job.result.moments, reel: job.result.reel, reels: job.result.reels || (job.result.reel ? [job.result.reel] : []), sections: job.result.sections || [] });
      }
      return send(out);
    }

    // ---- Phone upload: hand out a signed link the phone can send the video to ----
    if (action === "upload_start") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);
      const ext = String(body.name || "").split(".").pop()?.toLowerCase() || "";
      if (!["mp4", "mov", "webm", "mkv", "m4v"].includes(ext)) return send({ error: "Please choose an mp4, mov, webm, mkv or m4v video." }, 400);
      const size = Number(body.size) || 0;
      if (size <= 0 || size > 500 * 1024 * 1024) return send({ error: "Videos can be at most 500 MB." }, 400);
      // Daily cap on uploads per person, kept in their private account data
      const today = new Date().toISOString().slice(0, 10);
      const meta = (who.user.app_metadata || {}) as Record<string, any>;
      const used = meta.clips_uploads?.day === today ? Number(meta.clips_uploads.n) || 0 : 0;
      if (used >= MAX_UPLOADS_PER_DAY) return send({ error: `You can upload ${MAX_UPLOADS_PER_DAY} videos a day. Try again tomorrow, or paste a link instead.` }, 429);
      await admin.auth.admin.updateUserById(userId, { app_metadata: { ...meta, clips_uploads: { day: today, n: used + 1 } } });
      const objectKey = `u/${userId}/${crypto.randomUUID()}.${ext}`;
      return send({ key: objectKey, putUrl: await r2Url("PUT", objectKey, 3600) });
    }

    // ---- Photo clips: signed links for the phone to send photos (or a voice recording) to ----
    if (action === "photo_upload") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);
      const kinds = Array.isArray(body.kinds) ? body.kinds.slice(0, 21) : [];
      if (!kinds.length) return send({ error: "Bad request." }, 400);
      const today = new Date().toISOString().slice(0, 10);
      const meta = (who.user.app_metadata || {}) as Record<string, any>;
      const used = meta.photo_uploads?.day === today ? Number(meta.photo_uploads.n) || 0 : 0;
      if (used + kinds.length > MAX_PHOTOS_PER_DAY) return send({ error: `You can upload ${MAX_PHOTOS_PER_DAY} photos a day. Try again tomorrow.` }, 429);
      await admin.auth.admin.updateUserById(userId, { app_metadata: { ...meta, photo_uploads: { day: today, n: used + kinds.length } } });
      const files = [];
      for (const k of kinds) {
        const voice = k === "voice";
        const ext = voice ? "webm" : (k === "png" || k === "webp" ? k : "jpg");
        const objectKey = `u/${userId}/${crypto.randomUUID()}.${ext}`;
        files.push({ key: objectKey, putUrl: await r2Url("PUT", objectKey, 3600) });
      }
      return send({ files });
    }

    // Fresh viewing links for saved drafts (photos are kept for 7 days)
    if (action === "photo_urls") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      const keys = Array.isArray(body.keys) ? body.keys.slice(0, 21).map(String) : [];
      const out: Record<string, string> = {};
      for (const k of keys) {
        if (k.startsWith(`u/${userId}/`) && (PHOTO_KEY.test(k) || UPLOAD_KEY.test(k))) out[k] = await r2Url("GET", k, 3600);
      }
      return send({ urls: out });
    }

    // Make the clip, or ask the AI for a storyboard. Credits are taken when it finishes.
    if (action === "photos_start" || action === "story_start") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);
      if (body.owns !== true) return send({ error: "Please confirm you own or may use these photos." }, 400);
      const rawItems = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
      if (!rawItems.length) return send({ error: "Add at least one photo." }, 400);
      const items = [];
      for (const it of rawItems) {
        const k = String(it?.key || "");
        const isVideo = it?.type === "video";
        if (!k.startsWith(`u/${userId}/`) || !(isVideo ? UPLOAD_KEY.test(k) : PHOTO_KEY.test(k))) return send({ error: "One of the photos was not found. Please add it again." }, 400);
        items.push({
          type: isVideo ? "video" : "photo", url: await r2Url("GET", k, 7200),
          caption: String(it?.caption || "").slice(0, 90),
          seconds: Math.max(0.5, Math.min(8, Number(it?.seconds) || 3)), transition: String(it?.transition || "").slice(0, 20),
        });
      }
      const str = (v: unknown, n: number) => String(v ?? "").slice(0, n);
      const common = { async: true, owner: userId, items, description: str(body.description, 600), businessName: str(body.businessName, 60) };
      if (action === "story_start") {
        const r = await fetch(`${server}/story`, { method: "POST", headers: hdr, body: JSON.stringify(common) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return send({ error: d.error || "Could not start the AI." }, 400);
        return send({ jobId: d.jobId });
      }
      const voiceKey = str(body.voice, 120);
      const c = body.closing && typeof body.closing === "object" ? body.closing : null;
      const r = await fetch(`${server}/photos`, {
        method: "POST", headers: hdr,
        body: JSON.stringify({
          ...common,
          size: str(body.size, 12), look: str(body.look, 20), strength: str(body.strength, 10),
          transition: str(body.transition, 20), motion: str(body.motion, 20), fx: str(body.fx, 1500),
          captionStyle: str(body.captionStyle, 12), captionPos: str(body.captionPos, 10),
          fit: body.fit === "fit" ? "fit" : "fill", seconds: Math.max(0.5, Math.min(8, Number(body.seconds) || 3)),
          title: str(body.title, 70),
          closing: c ? { name: str(c.name, 60), line: str(c.line, 80), contact: str(c.contact, 80) } : null,
          ...(r2Ready && body.logo === true ? { logoUrl: await r2Url("GET", `brand/${userId}/logo`, 7200), logoPos: str(body.logoPos, 20), logoSize: str(body.logoSize, 20) } : {}),
          ...(r2Ready && body.music === true ? { musicUrl: await r2Url("GET", `brand/${userId}/music`, 7200), musicVol: str(body.musicVol, 10) } : {}),
          ...(r2Ready && voiceKey && VOICE_KEY.test(voiceKey) && voiceKey.startsWith(`u/${userId}/`) ? { voiceUrl: await r2Url("GET", voiceKey, 7200) } : {}),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: d.error || "Could not start the clip." }, 400);
      return send({ jobId: d.jobId });
    }

    // ---- Logo and music: private files kept per person, used when making clips ----
    if (action === "brand_upload" || action === "brand_remove") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      const kind = body.kind === "music" ? "music" : body.kind === "logo" ? "logo" : "";
      if (!kind) return send({ error: "Bad request." }, 400);
      const brandKey = `brand/${userId}/${kind}`;
      if (action === "brand_remove") {
        await fetch(await r2Url("DELETE", brandKey, 60), { method: "DELETE" }).catch(() => null);
        return send({ ok: true });
      }
      const ext = String(body.name || "").split(".").pop()?.toLowerCase() || "";
      const okExt = kind === "logo" ? ["png", "jpg", "jpeg", "webp"] : ["mp3", "m4a", "wav", "aac", "ogg"];
      if (!okExt.includes(ext)) return send({ error: kind === "logo" ? "Please choose a png, jpg or webp image." : "Please choose an mp3, m4a, wav, aac or ogg file." }, 400);
      const size = Number(body.size) || 0;
      const maxSize = kind === "logo" ? 3 * 1024 * 1024 : 25 * 1024 * 1024;
      if (size <= 0 || size > maxSize) return send({ error: kind === "logo" ? "The logo can be at most 3 MB." : "The music file can be at most 25 MB." }, 400);
      return send({ putUrl: await r2Url("PUT", brandKey, 900) });
    }

    // ---- Photo from a link: the server fetches it, shrinks it and keeps a private copy for 7 days ----
    if (action === "photo_link") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);
      let link = "";
      try { link = directLink(String(body.url || "").trim()); if (new URL(link).protocol !== "https:") throw new Error(); }
      catch { return send({ error: "Paste a full https link to a photo." }, 400); }
      const today = new Date().toISOString().slice(0, 10);
      const meta = (who.user.app_metadata || {}) as Record<string, any>;
      const used = meta.photo_uploads?.day === today ? Number(meta.photo_uploads.n) || 0 : 0;
      if (used + 1 > MAX_PHOTOS_PER_DAY) return send({ error: `You can add ${MAX_PHOTOS_PER_DAY} photos a day. Try again tomorrow.` }, 429);
      const photoKey = `u/${userId}/${crypto.randomUUID()}.jpg`;
      const r = await fetch(`${server}/photo-fetch`, { method: "POST", headers: hdr, body: JSON.stringify({ url: link, putUrl: await r2Url("PUT", photoKey, 300) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: d.error || "Could not save that link." }, 400);
      await admin.auth.admin.updateUserById(userId, { app_metadata: { ...meta, photo_uploads: { day: today, n: used + 1 } } });
      return send({ key: photoKey, url: await r2Url("GET", photoKey, 3600) });
    }

    // ---- Logo or music from a link: the server fetches it once and keeps a private copy ----
    if (action === "brand_link") {
      if (!r2Ready) return send({ error: "Uploads are not set up yet." }, 503);
      const kind = body.kind === "music" ? "music" : body.kind === "logo" ? "logo" : "";
      let link = "";
      try { link = directLink(String(body.url || "").trim()); if (new URL(link).protocol !== "https:") throw new Error(); }
      catch { return send({ error: "Paste a full https link." }, 400); }
      if (!kind) return send({ error: "Bad request." }, 400);
      const r = await fetch(`${server}/brand-fetch`, {
        method: "POST", headers: hdr,
        body: JSON.stringify({ kind, url: link, putUrl: await r2Url("PUT", `brand/${userId}/${kind}`, 300) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: d.error || "Could not save that link." }, 400);
      return send({ ok: true });
    }

    // ---- Starting a job ----
    let source: string;
    if (body.upload) {
      const objectKey = String(body.upload);
      if (!r2Ready || !objectKey.startsWith(`u/${userId}/`) || !UPLOAD_KEY.test(objectKey)) return send({ error: "That upload was not found." }, 400);
      source = await r2Url("GET", objectKey, 7200);
    } else {
      try {
        source = directLink(String(body.url || "").trim());
        if (new URL(source).protocol !== "https:") throw new Error();
      } catch {
        return send({ error: "Paste a full https link to the video." }, 400);
      }
    }
    if (body.owns !== true) return send({ error: "Please confirm you have the right to use this video." }, 400);

    if (action === "cut_start") {
      const r = await fetch(`${server}/cut`, {
        method: "POST", headers: hdr,
        body: JSON.stringify({
          async: true, owner: userId, analysisId: String(body.analysisId || ""), url: source, start: Number(body.start), end: Number(body.end),
          parts: Array.isArray(body.parts) ? body.parts.slice(0, 8) : undefined,
          orig: Array.isArray(body.orig) ? body.orig.slice(0, 8).map((o: any) => ({ start: Number(o.start), end: Number(o.end) })) : undefined,
          lines: Array.isArray(body.lines) ? body.lines.slice(0, 120) : undefined,
          captions: body.captions === true, vertical: body.vertical === true,
          style: body.style && typeof body.style === "object" ? { look: String(body.style.look ?? "").slice(0, 20), motion: String(body.style.motion ?? "").slice(0, 20), effect: String(body.style.effect ?? "").slice(0, 20), vfx: String(body.style.vfx ?? "").slice(0, 20), opening: String(body.style.opening ?? "").slice(0, 20), ending: String(body.style.ending ?? "").slice(0, 20), musicStart: String(body.style.musicStart ?? "").slice(0, 10), transition: String(body.style.transition ?? "").slice(0, 20), strength: String(body.style.strength ?? "").slice(0, 10) } : undefined,
          ...(r2Ready && body.logo === true ? { logoUrl: await r2Url("GET", `brand/${userId}/logo`, 7200), logoPos: String(body.logoPos || ""), logoSize: String(body.logoSize || "") } : {}),
          ...(r2Ready && body.music === true ? { musicUrl: await r2Url("GET", `brand/${userId}/music`, 7200), musicVol: String(body.musicVol || "") } : {}),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: d.error || "Could not start the clip." }, 400);
      return send({ jobId: d.jobId });
    }

    // action "start": find the best moments (credits are taken when it finishes, and only if it works)
    if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);

    const r = await fetch(`${server}/analyze`, {
      method: "POST", headers: hdr,
      body: JSON.stringify({
        async: true, owner: userId, url: source,
        count: Math.max(1, Math.min(3, parseInt(body.count, 10) || 3)),
        maxSeconds: Math.max(20, Math.min(180, parseInt(body.maxSeconds, 10) || 60)),
        maxMinutes: body.more === true ? Math.min(60, available * 10) : Math.min(60, available),
        mode: body.mode === "reel" ? "reel" : "clips",
        more: body.more === true,
        moreOf: body.more === true ? String(body.moreOf || "") : undefined,
        avoid: Array.isArray(body.avoid) ? body.avoid.slice(0, 30).map((r: any) => [Number(r?.[0]), Number(r?.[1])]) : undefined,
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return send({ error: d.error || "Could not start looking at this video." }, 400);
    return send({ jobId: d.jobId });
  } catch (e) {
    console.error("Clips error:", e);
    return send({ error: "Something went wrong. Try again." }, 500);
  }
});
