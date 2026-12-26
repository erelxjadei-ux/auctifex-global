import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const send = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Turns Google Drive and Dropbox share links into direct download links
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

  let admin: ReturnType<typeof createClient> | null = null;
  let requestId: string | null = null;
  let reserved = false;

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

    admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: account } = await admin.from("profiles")
      .select("blocked, credits_remaining, pro, is_pro").eq("id", userId).maybeSingle();
    if (!account) return send({ error: "No account found." }, 403);
    if (account.blocked) return send({ error: "This account is blocked. Contact support." }, 403);

    const body = await req.json();
    let source: string;
    try {
      source = directLink(String(body.url || "").trim());
      if (new URL(source).protocol !== "https:") throw new Error();
    } catch {
      return send({ error: "Paste a full https link to the video." }, 400);
    }
    if (body.owns !== true) return send({ error: "Please confirm you have the right to use this video." }, 400);

    // Cutting a chosen clip costs nothing: it was paid for when the moments were found
    if (body.action === "cut") {
      const start = Number(body.start), end = Number(body.end);
      const r = await fetch(server + "/cut", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": key },
        body: JSON.stringify({ url: source, start, end, parts: Array.isArray(body.parts) ? body.parts.slice(0, 8) : undefined, lines: Array.isArray(body.lines) ? body.lines.slice(0, 120) : undefined, captions: body.captions === true, vertical: body.vertical === true }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        return send({ error: d.error || "Could not make the clip." }, 400);
      }
      return new Response(r.body, { headers: { ...cors, "Content-Type": "video/mp4" } });
    }

    // Find the best moments: pay by the source minute, refund if it fails
    const now = Date.now();
    const planCredits = Math.max(0, ...["clips", "all"].map((k) =>
      account.pro?.[k] && new Date(account.pro[k].until).getTime() > now ? Number(account.pro[k].credits) || 0 : 0));
    const available = Math.max(account.credits_remaining || 0, planCredits);
    if (available < 1) return send({ error: "You need at least 1 credit. See Plans & credits in the menu." }, 402);
    const maxMinutes = Math.min(30, available);

    const count = Math.max(1, Math.min(3, parseInt(body.count, 10) || 3));
    const maxSeconds = Math.max(20, Math.min(180, parseInt(body.maxSeconds, 10) || 60));
    const r = await fetch(server + "/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({ url: source, count, maxSeconds, maxMinutes, mode: body.mode === "reel" ? "reel" : "clips" }),
    });
    const found = await r.json().catch(() => ({}));
    if (!r.ok) return send({ error: found.error || "Could not look at this video." }, 400);

    const cost = Math.max(1, Math.min(30, Number(found.minutes) || 1));
    requestId = crypto.randomUUID();
    const { data: spend, error: spendError } = await admin.rpc("spend_credits", {
      p_request: requestId, p_user: userId, p_tool: "clips", p_cost: cost,
    });
    if (spendError) throw new Error("Could not reserve credits.");
    if (!spend?.allowed) return send({ error: `Not enough credits. This video needs ${cost}.` }, 402);
    reserved = true;
    await admin.rpc("finish_spend", { p_request: requestId });
    reserved = false;

    return send({ success: true, cost, minutes: found.minutes, duration: found.duration, moments: found.moments, reel: found.reel });
  } catch (e) {
    if (reserved && requestId && admin) await admin.rpc("refund_spend", { p_request: requestId }).catch(() => {});
    console.error("Clips error:", e);
    return send({ error: "Something went wrong. Try again." }, 500);
  }
});
