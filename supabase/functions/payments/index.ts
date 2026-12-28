// Flutterwave payments. Live address: /functions/v1/bright-worker. Deploy with "Verify JWT" OFF: Flutterwave's webhook has
// no Supabase login. Users are checked below; webhooks by their secret hash.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const APP_URL = "https://erelxjadei-ux.github.io/auctifex-global/";

// Prices live on the server so nobody can change them from the browser.
// "credits" for Pro plans is the 30-day allowance.
type Currency = "NGN" | "USD";
const PRODUCTS: Record<string, { credits: number } & Record<Currency, number>> = {
  pack100: { credits: 100, NGN: 4200, USD: 3 },
  pack500: { credits: 500, NGN: 18900, USD: 13.5 },
  pack1000: { credits: 1000, NGN: 33600, USD: 24 },
  social: { credits: 150, NGN: 4000, USD: 2.85 },
  bio: { credits: 150, NGN: 4000, USD: 2.85 },
  proposal: { credits: 150, NGN: 4000, USD: 2.85 },
  clients: { credits: 0, NGN: 3000, USD: 2.15 },
  clips: { credits: 200, NGN: 7000, USD: 5 },
  all: { credits: 500, NGN: 14500, USD: 10.35 },
};

// "custom" lets the buyer choose how many credits; the price per credit is set here
const CREDIT_PRICE: Record<Currency, number> = { NGN: 42, USD: 0.03 };
const CUSTOM_MIN: Record<Currency, number> = { NGN: 20, USD: 50 };
const CUSTOM_MAX = 5000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const flwKey = Deno.env.get("FLUTTERWAVE_SECRET_KEY");
    if (!flwKey || !secretKeys.default) throw new Error("Payments are not set up.");

    const admin = createClient(url, secretKeys.default, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const flutterwave = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(`https://api.flutterwave.com/v3${path}`, {
        ...init,
        signal: AbortSignal.timeout(20_000),
        headers: {
          Authorization: `Bearer ${flwKey}`,
          "Content-Type": "application/json",
        },
      });
      return { ok: response.ok, status: response.status, body: await response.json() };
    };

    // Ask Flutterwave what really happened, then add credits (once only)
    const settle = async (txRef: string) => {
      const { data: payment } = await admin
        .from("payments").select("*").eq("tx_ref", txRef).maybeSingle();
      if (!payment) return "unknown";
      if (payment.status === "paid") return "paid";

      const result = await flutterwave(
        `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
      );
      // 400/404: no completed attempt yet. Other errors should be retried.
      if (!result.ok && result.status !== 400 && result.status !== 404) {
        throw new Error("Could not reach Flutterwave. Try again shortly.");
      }

      const tx = result.body?.data;
      if (
        tx?.status !== "successful" || tx.tx_ref !== txRef ||
        tx.currency !== (payment.currency ?? "NGN") || Number(tx.amount) < Number(payment.amount)
      ) {
        return "pending";
      }

      const { error } = await admin.rpc("fulfil_payment", { p_tx_ref: txRef });
      if (error) throw new Error("Payment received but not added yet.");
      return "paid";
    };

    const body = await req.json();

    // 1. Flutterwave webhook
    const hash = req.headers.get("verif-hash");
    if (hash !== null) {
      if (hash !== Deno.env.get("FLUTTERWAVE_SECRET_HASH")) {
        return respond({ error: "Not allowed" }, 401);
      }
      const txRef = body?.data?.tx_ref ?? body?.txRef;
      if (typeof txRef === "string") await settle(txRef);
      return respond({ received: true });
    }

    // 2. Requests from a signed-in user
    const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    const { data: auth } = await admin.auth.getUser(token);
    const user = auth?.user;
    if (!user) return respond({ error: "Please log in first." }, 401);

    if (body.action === "delete_account") {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) {
        console.error("Delete account error:", error.message);
        throw new Error("Could not delete the account. Contact support.");
      }
      return respond({ deleted: true });
    }

    if (body.action === "checkout") {
      const currency: Currency = body.currency === "USD" ? "USD" : "NGN";

      const { data: account } = await admin.from("profiles").select("blocked").eq("id", user.id).maybeSingle();
      if (account?.blocked) return respond({ error: "This account is blocked. Contact support." }, 403);

      // Prices set in the admin area win; the numbers at the top of this file are the fallback
      const live: Record<string, number> = {};
      const { data: priceRows } = await admin.from("prices").select("key, ngn, usd");
      for (const row of priceRows ?? []) {
        const value = Number(currency === "USD" ? row.usd : row.ngn);
        if (Number.isFinite(value) && value > 0) live[row.key] = value;
      }
      const creditPrice = live.credit ?? CREDIT_PRICE[currency];

      let product = Object.hasOwn(PRODUCTS, body.product)
        ? { amount: live[body.product] ?? PRODUCTS[body.product][currency], credits: PRODUCTS[body.product].credits }
        : null;
      if (body.product === "custom") {
        const credits = body.credits;
        const min = CUSTOM_MIN[currency];
        if (!Number.isInteger(credits) || credits < min || credits > CUSTOM_MAX) {
          return respond({ error: `Choose ${min} to ${CUSTOM_MAX} credits.` }, 400);
        }
        const amount = Math.round(credits * creditPrice * 100) / 100;
        product = { amount, credits };
      }
      if (!product) return respond({ error: "Unknown item." }, 400);

      const txRef = `auc-${crypto.randomUUID()}`;
      const { error } = await admin.from("payments").insert({
        tx_ref: txRef,
        user_id: user.id,
        product: body.product,
        amount: product.amount,
        credits: product.credits,
        currency,
      });
      if (error) throw new Error("Could not start the payment.");

      const result = await flutterwave("/payments", {
        method: "POST",
        body: JSON.stringify({
          tx_ref: txRef,
          amount: product.amount,
          currency,
          redirect_url: APP_URL,
          customer: { email: user.email },
          customizations: { title: "AUCTIFEX" },
        }),
      });

      const link = result.body?.data?.link;
      if (!result.ok || !link) {
        console.error("Flutterwave checkout error:", result.status, result.body?.message);
        throw new Error("Could not open the payment page. Try again.");
      }
      return respond({ link, currency });
    }

    if (body.action === "check") {
      const { data: pending } = await admin
        .from("payments").select("tx_ref")
        .eq("user_id", user.id).eq("status", "pending")
        .order("created_at", { ascending: false }).limit(5);

      let added = 0;
      for (const item of pending ?? []) {
        if (await settle(item.tx_ref) === "paid") added++;
      }
      return respond({ added });
    }

    return respond({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Payment error:", error);
    return respond(
      { error: error instanceof Error ? error.message : "Payment failed." },
      500,
    );
  }
});
