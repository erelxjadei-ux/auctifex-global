import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

      // Finished moments: charge once (the job id doubles as the credit request id)
      if (job.result) {
        if (!job.charged) {
          const cost = Math.max(1, Math.min(60, Number(job.result.minutes) || 1));
          const { data: spend, error: spendError } = await admin.rpc("spend_credits", {
            p_request: jobId, p_user: userId, p_tool: "clips", p_cost: cost,
          });
          if (spendError) return send({ status: "running", percent: 99, stage: "Finishing" }); // another check is charging; the next one will see it
          if (!spend?.allowed) return send({ ...out, status: "error", error: `Not enough credits. This video needs ${cost}.` });
          await admin.rpc("finish_spend", { p_request: jobId });
          await fetch(`${server}/job/${jobId}/charged`, { method: "POST", headers: hdr, body: JSON.stringify({ cost }) });
          job.cost = cost;
        }
        return send({ ...out, success: true, cost: job.cost, minutes: job.result.minutes, duration: job.result.duration, moments: job.result.moments, reel: job.result.reel });
      }
      return send(out);
    }

    // ---- Starting a job ----
    let source: string;
    try {
      source = directLink(String(body.url || "").trim());
      if (new URL(source).protocol !== "https:") throw new Error();
    } catch {
      return send({ error: "Paste a full https link to the video." }, 400);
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
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return send({ error: d.error || "Could not start the clip." }, 400);
      return send({ jobId: d.jobId });
    }

    // action "start": find the best moments (credits are taken when it finishes, and only if it works)
    const now = Date.now();
    const planCredits = Math.max(0, ...["clips", "all"].map((k) =>
      account.pro?.[k] && new Date(account.pro[k].until).getTime() > now ? Number(account.pro[k].credits) || 0 : 0));
    const available = Math.max(account.credits_remaining || 0, planCredits);
    if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);

    const r = await fetch(`${server}/analyze`, {
      method: "POST", headers: hdr,
      body: JSON.stringify({
        async: true, owner: userId, url: source,
        count: Math.max(1, Math.min(3, parseInt(body.count, 10) || 3)),
        maxSeconds: Math.max(20, Math.min(180, parseInt(body.maxSeconds, 10) || 60)),
        maxMinutes: Math.min(60, available),
        mode: body.mode === "reel" ? "reel" : "clips",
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
