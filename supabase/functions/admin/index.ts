// AUCTIFEX admin. Deployed at the address hyper-worker (the admin page calls it by that address) with "Verify JWT" ON.
// Three checks guard everything: a valid login, a row in the admins table, and the admin password
// (secret ADMIN_PASSCODE, at least 8 characters). The browser never holds a master key.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sign(key: string, text: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const SESSION_MS = 30 * 60 * 1000;
const PLANS = ["social", "bio", "proposal", "clients", "all"];
const PRICE_KEYS = ["pack100", "social", "bio", "proposal", "clients", "all", "credit"];
const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

class Refused extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const passcode = Deno.env.get("ADMIN_PASSCODE") ?? "";
    if (!secretKeys.default) throw new Error("Server is not set up.");
    if (passcode.length < 8) return respond({ error: "Admin is not set up yet." }, 503);

    const db = createClient(url, secretKeys.default, { auth: { persistSession: false, autoRefreshToken: false } });

    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    const { data: auth } = await db.auth.getUser(jwt);
    const user = auth?.user;
    if (!user) return respond({ error: "Please log in first." }, 401);

    const body = await req.json().catch(() => ({}));
    const action = typeof body.action === "string" ? body.action : "";

    const audit = async (name: string, target: string | null, details: Record<string, unknown> = {}, ok = true) => {
      await db.from("audit_log").insert({ admin_id: user.id, action: name, target, details, ok });
    };

    // 1. Must be on the admins list
    const { data: me } = await db.from("admins").select("role, email").eq("user_id", user.id).maybeSingle();
    if (!me) {
      await audit("denied", user.email ?? user.id, { action }, false);
      return respond({ error: "Not allowed." }, 403);
    }

    const mint = async () => {
      const exp = Date.now() + SESSION_MS;
      return `${exp}.${await sign(passcode, `${user.id}.${exp}`)}`;
    };
    const done = async (data: Record<string, unknown> = {}) => respond({ ...data, session: await mint() });

    // 2. Admin password (5 wrong tries in 15 minutes locks it for the rest of that time)
    if (action === "unlock") {
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count } = await db.from("audit_log").select("id", { count: "exact", head: true })
        .eq("admin_id", user.id).eq("action", "unlock_fail").gte("created_at", since);
      if ((count ?? 0) >= 5) return respond({ error: "Too many wrong tries. Wait 15 minutes." }, 429);

      const given = typeof body.passcode === "string" ? body.passcode.slice(0, 200) : "";
      if (!same(await sign("check", given), await sign("check", passcode))) {
        await audit("unlock_fail", null, {}, false);
        return respond({ error: "Wrong password." }, 401);
      }
      await audit("unlock", null);
      return done({ email: me.email, role: me.role });
    }

    // 3. A valid unlock session
    const [exp, sig] = typeof body.session === "string" ? body.session.split(".") : ["", ""];
    if (!exp || !sig || Number(exp) < Date.now() || !same(sig, await sign(passcode, `${user.id}.${exp}`))) {
      return respond({ error: "Session ended. Enter the admin password again.", locked: true }, 401);
    }

    const must = (error: { message: string } | null, what: string) => {
      if (error) {
        console.error(what, error.message);
        throw new Refused(`${what} failed: ${error.message.slice(0, 120)}`);
      }
    };
    const userId = () => {
      if (!isUuid(body.id)) throw new Refused("Bad user.");
      return body.id as string;
    };
    const int = (v: unknown, min: number, max: number, name: string) => {
      if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) {
        throw new Refused(`${name} must be a whole number from ${min} to ${max}.`);
      }
      return v as number;
    };

    switch (action) {
      case "stats": {
        const { data, error } = await db.rpc("admin_stats");
        must(error, "Stats");
        return done({ stats: data });
      }

      case "users": {
        const q = text(body.q, 100);
        const page = int(body.page ?? 0, 0, 1000, "Page");
        const filter = ["all", "today", "active", "pro", "blocked"].includes(body.filter) ? body.filter : "all";
        const { data, error } = await db.rpc("admin_users", { p_q: q, p_limit: 30, p_offset: page * 30, p_filter: filter });
        must(error, "Users");
        return done({ users: data });
      }

      case "user": {
        const id = userId();
        const [account, payments, usage, clients, history, messages] = await Promise.all([
          db.rpc("admin_user", { p_id: id }),
          db.from("payments").select("tx_ref, product, amount, currency, credits, status, test, created_at")
            .eq("user_id", id).order("created_at", { ascending: false }).limit(20),
          db.from("usage").select("tool, cost, source, status, created_at")
            .eq("user_id", id).order("created_at", { ascending: false }).limit(20),
          db.from("clients").select("id", { count: "exact", head: true }).eq("user_id", id),
          db.from("saved_results").select("id", { count: "exact", head: true }).eq("user_id", id),
          db.from("support_messages").select("id", { count: "exact", head: true }).eq("user_id", id),
        ]);
        must(account.error, "User");
        if (!account.data) throw new Refused("No such user.", 404);
        return done({
          user: { ...account.data, clients: clients.count ?? 0, history: history.count ?? 0, messages: messages.count ?? 0 },
          payments: payments.data ?? [],
          usage: usage.data ?? [],
        });
      }

      // Edit several fields at once, like a table editor. Only the fields sent are changed.
      case "user_update": {
        const id = userId();
        const f = body.fields && typeof body.fields === "object" ? body.fields : {};
        const { data: current, error: readError } = await db.from("profiles")
          .select("credits_remaining, is_pro, pro, blocked, blocked_reason").eq("id", id).maybeSingle();
        must(readError, "User");
        if (!current) throw new Refused("This user has no profile row to edit.", 404);
        const patch: Record<string, unknown> = {};
        if ("credits_remaining" in f) patch.credits_remaining = int(f.credits_remaining, 0, 1_000_000, "Credits");
        if ("is_pro" in f) patch.is_pro = f.is_pro === true;
        if ("blocked" in f) {
          const { data: other } = await db.from("admins").select("user_id").eq("user_id", id).maybeSingle();
          if (other && f.blocked === true) throw new Refused("An admin account cannot be blocked here.");
          patch.blocked = f.blocked === true;
          patch.blocked_reason = patch.blocked ? text(f.blocked_reason, 200) : null;
        } else if ("blocked_reason" in f) {
          patch.blocked_reason = text(f.blocked_reason, 200);
        }
        if ("pro" in f) {
          if (!f.pro || typeof f.pro !== "object") throw new Refused("Bad plans.");
          const next: Record<string, unknown> = { ...(current.pro ?? {}) };
          for (const [plan, value] of Object.entries(f.pro as Record<string, unknown>)) {
            if (!PLANS.includes(plan)) throw new Refused("Unknown plan.");
            if (value === null) { delete next[plan]; continue; }
            const v = value as { until?: unknown; credits?: unknown };
            const when = typeof v.until === "string" ? Date.parse(v.until) : NaN;
            const now = Date.now();
            if (!Number.isFinite(when) || when < now - 366 * 86400_000 || when > now + 3650 * 86400_000) {
              throw new Refused("Plan end date must be within the last year and the next 10 years.");
            }
            next[plan] = { until: new Date(when).toISOString(), credits: int(v.credits, 0, 100_000, "Plan credits") };
          }
          patch.pro = next;
        }
        if (!Object.keys(patch).length) throw new Refused("Nothing to change.");
        const { error } = await db.from("profiles").update(patch).eq("id", id);
        must(error, "Save");
        const before: Record<string, unknown> = {};
        for (const key of Object.keys(patch)) before[key] = (current as Record<string, unknown>)[key];
        await audit("user_update", id, { before, after: patch, reason: text(body.reason, 200) });
        return done();
      }

      case "delete_user": {
        const id = userId();
        const { data: account } = await db.rpc("admin_user", { p_id: id });
        if (!account) throw new Refused("No such user.", 404);
        if (text(body.confirm, 200).toLowerCase() !== String(account.email).toLowerCase()) {
          throw new Refused("The email you typed does not match.");
        }
        const { error } = await db.rpc("admin_delete_user", { p_id: id });
        must(error, "Delete user");
        await audit("delete_user", id, { email: account.email });
        return done();
      }

      case "credits": {
        const id = userId();
        const set = body.mode === "set";
        const amount = set ? int(body.amount, 0, 1_000_000, "Credits") : int(body.amount, -1_000_000, 1_000_000, "Credits");
        if (!set && amount === 0) throw new Refused("Enter a number other than 0.");
        const { data: before } = await db.from("profiles").select("credits_remaining").eq("id", id).maybeSingle();
        const { data, error } = await db.rpc("admin_adjust_credits", { p_user: id, p_amount: amount, p_set: set });
        must(error, "Credits");
        await audit(set ? "credits_set" : "credits_add", id, { amount, before: before?.credits_remaining, after: data, reason: text(body.reason, 200) });
        return done({ credits_remaining: data });
      }

      case "plan_grant": {
        const id = userId();
        if (!PLANS.includes(body.plan)) throw new Refused("Unknown plan.");
        const days = int(body.days, 1, 365, "Days");
        const credits = int(body.credits ?? 0, 0, 100_000, "Credits");
        const { data, error } = await db.rpc("admin_grant_plan", { p_user: id, p_plan: body.plan, p_days: days, p_credits: credits });
        must(error, "Grant plan");
        await audit("plan_grant", id, { plan: body.plan, days, credits });
        return done({ bucket: data });
      }

      case "plan_remove": {
        const id = userId();
        if (!PLANS.includes(body.plan)) throw new Refused("Unknown plan.");
        const { error } = await db.rpc("admin_remove_plan", { p_user: id, p_plan: body.plan });
        must(error, "Remove plan");
        await audit("plan_remove", id, { plan: body.plan });
        return done();
      }

      case "unlimited": {
        const id = userId();
        const value = body.value === true;
        const { error } = await db.from("profiles").update({ is_pro: value }).eq("id", id);
        must(error, "Unlimited");
        await audit(value ? "unlimited_on" : "unlimited_off", id);
        return done();
      }

      case "block": {
        const id = userId();
        const blocked = body.blocked === true;
        const { data: other } = await db.from("admins").select("user_id").eq("user_id", id).maybeSingle();
        if (other) throw new Refused("An admin account cannot be blocked here.");
        const reason = text(body.reason, 200);
        const { error } = await db.from("profiles").update({ blocked, blocked_reason: blocked ? reason : null }).eq("id", id);
        must(error, "Block");
        await audit(blocked ? "block" : "unblock", id, { reason });
        return done();
      }

      case "payments": {
        const status = ["all", "pending", "paid", "test"].includes(body.status) ? body.status : "all";
        const { data, error } = await db.rpc("admin_payments", { p_status: status, p_limit: 100 });
        must(error, "Payments");
        return done({ payments: data });
      }

      case "recheck": {
        const txRef = text(body.tx_ref, 80);
        if (!/^auc-[0-9a-f-]{36}$/i.test(txRef)) throw new Refused("Bad payment reference.");
        const flwKey = Deno.env.get("FLUTTERWAVE_SECRET_KEY");
        if (!flwKey) throw new Refused("Flutterwave is not set up.");
        const { data: payment } = await db.from("payments").select("*").eq("tx_ref", txRef).maybeSingle();
        if (!payment) throw new Refused("No such payment.", 404);
        if (payment.status === "paid") return done({ result: "paid" });

        const response = await fetch(
          `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
          { signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${flwKey}` } },
        );
        const json = await response.json().catch(() => ({}));
        if (!response.ok && response.status !== 400 && response.status !== 404) {
          throw new Refused("Could not reach Flutterwave. Try again shortly.");
        }
        const tx = json?.data;
        if (tx?.status !== "successful" || tx.tx_ref !== txRef ||
          tx.currency !== (payment.currency ?? "NGN") || Number(tx.amount) < Number(payment.amount)) {
          await audit("recheck", txRef, { result: "pending" });
          return done({ result: "pending" });
        }
        const { error } = await db.rpc("fulfil_payment", { p_tx_ref: txRef });
        must(error, "Add credits");
        await audit("recheck", txRef, { result: "paid" });
        return done({ result: "paid" });
      }

      // Test payments: count first, then mark, then delete only the marked ones
      case "payments_mark": {
        const when = typeof body.before === "string" ? Date.parse(body.before) : NaN;
        if (!Number.isFinite(when) || when > Date.now() + 60_000) throw new Refused("Pick a date and time that is not in the future.");
        const apply = body.apply === true;
        const { data, error } = await db.rpc("admin_mark_test_payments", { p_before: new Date(when).toISOString(), p_apply: apply });
        must(error, "Mark payments");
        if (apply) await audit("payments_mark_test", null, { before: new Date(when).toISOString(), ...data });
        return done({ result: data, applied: apply });
      }

      case "payment_test": {
        const txRef = text(body.tx_ref, 80);
        if (!/^auc-[0-9a-f-]{36}$/i.test(txRef)) throw new Refused("Bad payment reference.");
        const { error } = await db.from("payments").update({ test: body.test === true }).eq("tx_ref", txRef);
        must(error, "Update payment");
        await audit(body.test === true ? "payment_mark_test" : "payment_unmark_test", txRef);
        return done();
      }

      case "payments_delete_test": {
        if (body.confirm !== "DELETE") throw new Refused('Type DELETE to confirm.');
        const { data, error } = await db.rpc("admin_delete_test_payments");
        must(error, "Delete test payments");
        await audit("payments_delete_test", null, { deleted: data });
        return done({ deleted: data });
      }

      case "daily": {
        const { data, error } = await db.rpc("admin_daily", { p_days: 14 });
        must(error, "Chart");
        return done({ days: data });
      }

      case "activity": {
        const { data, error } = await db.rpc("admin_activity", { p_limit: 100 });
        must(error, "Activity");
        return done({ activity: data });
      }

      case "announcements": {
        const { data, error } = await db.from("announcements").select("id, message, active, created_at")
          .order("created_at", { ascending: false }).limit(10);
        must(error, "Announcements");
        return done({ announcements: data });
      }

      case "announce": {
        const message = text(body.text, 300);
        if (!message) throw new Refused("Write the announcement first.");
        await db.from("announcements").update({ active: false }).eq("active", true);
        const { error } = await db.from("announcements").insert({ message, active: true });
        must(error, "Announce");
        await audit("announce", null, { message });
        return done();
      }

      case "announce_clear": {
        const { error } = await db.from("announcements").update({ active: false }).eq("active", true);
        must(error, "Clear announcement");
        await audit("announce_clear", null);
        return done();
      }

      case "prices": {
        const { data, error } = await db.from("prices").select("key, ngn, usd, updated_at").order("key");
        must(error, "Prices");
        return done({ prices: data });
      }

      case "price_set": {
        if (!PRICE_KEYS.includes(body.key)) throw new Refused("Unknown price.");
        const ngn = Number(body.ngn), usd = Number(body.usd);
        if (!Number.isFinite(ngn) || ngn < 1 || ngn > 10_000_000) throw new Refused("Naira price must be 1 to 10,000,000.");
        if (!Number.isFinite(usd) || usd < 0.001 || usd > 100_000) throw new Refused("Dollar price must be 0.001 to 100,000.");
        const { data: before } = await db.from("prices").select("ngn, usd").eq("key", body.key).maybeSingle();
        const row = { key: body.key, ngn: Math.round(ngn * 100) / 100, usd: Math.round(usd * 10000) / 10000, updated_at: new Date().toISOString() };
        const { error } = await db.from("prices").upsert(row);
        must(error, "Save price");
        await audit("price_set", body.key, { before, after: { ngn: row.ngn, usd: row.usd } });
        return done({ price: row });
      }

      case "threads": {
        const { data, error } = await db.rpc("admin_support_threads");
        must(error, "Messages");
        return done({ threads: data });
      }

      case "thread": {
        const id = userId();
        const { data, error } = await db.from("support_messages").select("id, sender, body, created_at")
          .eq("user_id", id).order("created_at", { ascending: true }).limit(200);
        must(error, "Messages");
        await db.from("support_messages").update({ read: true }).eq("user_id", id).eq("sender", "user").eq("read", false);
        const { data: account } = await db.rpc("admin_user", { p_id: id });
        return done({ messages: data, email: account?.email ?? "" });
      }

      case "reply": {
        const id = userId();
        const message = text(body.text, 2000);
        if (!message) throw new Refused("Write a reply first.");
        const { error } = await db.from("support_messages").insert({ user_id: id, sender: "admin", body: message, read: true });
        must(error, "Reply");
        await audit("reply", id, { length: message.length });
        return done();
      }

      case "audit": {
        const { data, error } = await db.from("audit_log").select("id, action, target, details, ok, created_at")
          .order("created_at", { ascending: false }).limit(100);
        must(error, "Audit log");
        return done({ audit: data });
      }

      default:
        return respond({ error: "Unknown action." }, 400);
    }
  } catch (error) {
    if (error instanceof Refused) return respond({ error: error.message }, error.status);
    console.error("Admin error:", error);
    return respond({ error: "Something went wrong." }, 500);
  }
});
