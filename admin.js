/* © 2026 AUCTIFEX. All rights reserved. */
// Admin area. This page holds no master key. Every request goes to the "admin" function,
// which checks the login, the admins list and the admin password before it does anything.
const SUPABASE_URL = "https://cbveezxuiypsgfynifgb.supabase.co";
const SUPABASE_KEY = "sb_publishable_xWJ62kVBKhk8nCb2gxvVfw_1pDdj076";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const root = document.getElementById("adminRoot");
const lockBtn = document.getElementById("lockBtn");

let session = null;
try { session = sessionStorage.getItem("auc_admin") || null; } catch {}
let tab = "dashboard";
let refresher = null;
let render = null; // redraws the screen that is open

// Small builder. Text is always added as text, never as HTML, so nothing a user writes can run here.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === false || value == null) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
// Puts children in an element; arrays are spread and empty values skipped
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat().filter(kid => kid !== null && kid !== undefined && kid !== false));
}
const fmtDate = value => (value ? new Date(value).toLocaleString() : "never");
const fmtMoney = (amount, currency) =>
  (currency === "USD" ? "$" : "₦") + Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
const message = (text, good) => h("p", { class: "message " + (good ? "success" : ""), role: "status" }, text || "");

class Locked extends Error {}

async function call(action, data = {}) {
  const { data: result, error } = await sb.functions.invoke("hyper-worker", { body: { action, session, ...data } });
  if (error) {
    let info = {}, status = 0;
    try { status = error.context.status; info = await error.context.json(); } catch {}
    if (info.locked) {
      session = null;
      try { sessionStorage.removeItem("auc_admin"); } catch {}
      throw new Locked(info.error);
    }
    const hint = status === 404 ? "The function hyper-worker was not found. Check its address in Supabase."
      : status === 401 || status === 403 ? "Supabase refused the request (" + status + "). Log out, log in again and retry."
      : status >= 500 ? "The function crashed (" + status + "). Check its logs in Supabase."
      : "Could not reach the function. Check your connection and the function name (" + (error.name || "error") + ").";
    const failure = new Error(info.error || hint);
    failure.status = status;
    throw failure;
  }
  if (result?.session) {
    session = result.session;
    try { sessionStorage.setItem("auc_admin", session); } catch {}
  }
  return result;
}

// Runs a call and shows the answer or the problem in a message element
async function act(button, out, work, good) {
  button.disabled = true;
  try {
    await work();
    out.textContent = good || "Done.";
    out.className = "message success";
  } catch (error) {
    if (error instanceof Locked) return start();
    out.textContent = error.message;
    out.className = "message";
  } finally {
    button.disabled = false;
  }
}

// ---------- Sign in and password ----------
async function start() {
  clearInterval(refresher);
  lockBtn.classList.add("hidden");
  const { data } = await sb.auth.getSession();
  if (!data.session) return loginScreen();
  if (!session) return passwordScreen();
  appScreen();
}

function loginScreen() {
  const out = message("");
  const email = h("input", { type: "email", autocomplete: "username", placeholder: "Email", required: true });
  const pass = h("input", { type: "password", autocomplete: "current-password", placeholder: "Account password", required: true });
  const submit = h("button", { class: "primary-btn", type: "submit" }, "Log in");
  fill(root, h("form", {
    class: "gate",
    onsubmit: async event => {
      event.preventDefault();
      submit.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
      submit.disabled = false;
      if (error) { out.textContent = "Wrong email or password."; return; }
      start();
    }
  }, h("h2", {}, "Admin login"), email, pass, submit, out));
}

function passwordScreen() {
  const out = message("");
  const code = h("input", { type: "password", autocomplete: "off", placeholder: "Admin password", required: true });
  const submit = h("button", { class: "primary-btn", type: "submit" }, "Unlock");
  fill(root, h("form", {
    class: "gate",
    onsubmit: async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await call("unlock", { passcode: code.value });
        start();
      } catch (error) {
        out.textContent = error.message;
        code.value = "";
      }
      submit.disabled = false;
    }
  }, h("h2", {}, "Admin password"), code, submit, out,
  h("button", { type: "button", class: "text-link", onclick: async () => { await sb.auth.signOut(); start(); } }, "Log out")));
  code.focus();
}

lockBtn.addEventListener("click", () => {
  session = null;
  try { sessionStorage.removeItem("auc_admin"); } catch {}
  start();
});

// ---------- Main screen ----------
const TABS = [["dashboard", "Dashboard"], ["users", "Users"], ["payments", "Payments"],
  ["prices", "Prices"], ["support", "Support"], ["audit", "Log"]];
let supportUnread = 0;

function appScreen() {
  lockBtn.classList.remove("hidden");
  const bar = h("div", { class: "a-tabs" }, TABS.map(([id, label]) =>
    h("button", { type: "button", class: id === tab ? "on" : "", onclick: () => { tab = id; openUser = null; threadUser = null; appScreen(); } },
      label, id === "support" && supportUnread ? h("span", { class: "dot" }, supportUnread) : null)));
  const pane = h("div", { id: "pane" });
  fill(root, bar, pane);
  openTab(pane);
  clearInterval(refresher);
  // Live view: refresh every 15 seconds, but never while someone is typing
  refresher = setInterval(() => {
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!typing && render && !document.hidden) render();
  }, 15000);
}

function openTab(pane) {
  render = null;
  if (tab === "dashboard") return dashboard(pane);
  if (tab === "users") return usersTab(pane);
  if (tab === "payments") return paymentsTab(pane);
  if (tab === "prices") return pricesTab(pane);
  if (tab === "support") return supportTab(pane);
  if (tab === "audit") return auditTab(pane);
}

async function guard(pane, work) {
  try { await work(); } catch (error) {
    if (error instanceof Locked) return start();
    fill(pane, message(error.message));
  }
}

// Dashboard
function dashboard(pane) {
  render = () => guard(pane, async () => {
    const { stats } = await call("stats");
    supportUnread = Number(stats.support_unread) || 0;
    const tile = (label, value) => h("div", { class: "tile" }, h("small", {}, label), h("b", {}, value));
    const n = v => Number(v).toLocaleString();
    fill(pane, 
      h("div", { class: "tiles" },
        tile("Users", n(stats.users_total)), tile("New today", n(stats.users_today)),
        tile("Revenue (₦)", "₦" + n(stats.revenue_ngn)), tile("Revenue ($)", "$" + n(stats.revenue_usd)),
        tile("Today (₦)", "₦" + n(stats.revenue_today_ngn)), tile("Today ($)", "$" + n(stats.revenue_today_usd)),
        tile("Paid orders", n(stats.paid_count)), tile("Waiting payments", n(stats.pending_payments)),
        tile("Results today", n(stats.generations_today)), tile("Credits used today", n(stats.credits_used_today)),
        tile("Credits held by users", n(stats.credits_outstanding)), tile("Active Pro plans", n(stats.pro_active)),
        tile("Unread messages", n(stats.support_unread)), tile("Blocked accounts", n(stats.blocked))),
      h("p", { class: "a-note" }, "Updates every 15 seconds. Updated " + new Date().toLocaleTimeString() + "."));
    const dot = document.querySelector(".a-tabs button:nth-child(5)");
    if (dot) { dot.querySelector(".dot")?.remove(); if (supportUnread) dot.append(h("span", { class: "dot" }, supportUnread)); }
  });
  render();
}

// Users
let userQuery = "", userPage = 0, openUser = null, lastNote = "";
function usersTab(pane) {
  if (openUser) return userDetail(pane, openUser);
  const planChips = u => {
    const chips = [];
    if (u.is_pro) chips.push(h("span", { class: "chip good" }, "Unlimited"));
    for (const [name, bucket] of Object.entries(u.pro || {})) {
      if (new Date(bucket.until) > new Date()) chips.push(h("span", { class: "chip good" }, `${name} · ${bucket.credits}`));
    }
    if (u.blocked) chips.push(h("span", { class: "chip bad" }, "Blocked"));
    return h("div", { class: "chips" }, chips);
  };
  const search = h("input", { type: "search", placeholder: "Search by email", value: userQuery });
  const list = h("div");
  const form = h("form", { class: "a-search", onsubmit: event => { event.preventDefault(); userQuery = search.value.trim(); userPage = 0; render(); } },
    search, h("button", { class: "secondary-btn", type: "submit" }, "Search"));
  fill(pane, form, list);
  render = () => guard(pane, async () => {
    const { users } = await call("users", { q: userQuery, page: userPage });
    fill(list, 
      !users.length ? h("p", { class: "muted" }, "No users found.") : null,
      users.map(u => h("div", { class: "a-card tap", onclick: () => { openUser = u.id; appScreen(); } },
        h("h4", {}, u.email),
        h("small", {}, `${u.credits_remaining} credits · joined ${new Date(u.created_at).toLocaleDateString()}`),
        planChips(u))),
      h("div", { class: "a-row" },
        userPage > 0 ? h("button", { class: "secondary-btn", onclick: () => { userPage--; render(); } }, "← Newer") : null,
        users.length === 30 ? h("button", { class: "secondary-btn", onclick: () => { userPage++; render(); } }, "Older →") : null));
  });
  render();
}

function userDetail(pane, id) {
  const body = h("div");
  fill(pane, h("button", { class: "text-link", onclick: () => { openUser = null; appScreen(); } }, "← All users"), body);
  render = () => guard(pane, async () => {
    const { user: u, payments, usage } = await call("user", { id });
    const out = message(lastNote, true);
    lastNote = "";
    const amount = h("input", { type: "number", inputmode: "numeric", placeholder: "Credits", min: "0" });
    const reason = h("input", { type: "text", placeholder: "Reason (optional)", maxlength: "200" });
    const run = (button, label, work, good) => async () => {
      if (!confirm(`${label}\n\nUser: ${u.email}`)) return;
      await act(button, out, async () => { await work(); lastNote = good || "Done."; await render(); }, good);
    };
    const money = (button, mode, sign) => {
      const n = Number(amount.value);
      if (!Number.isInteger(n) || n < 0 || (mode === "add" && n === 0)) { out.textContent = "Enter a whole number of credits."; out.className = "message"; return null; }
      return { amount: sign * n, mode };
    };
    const addBtn = h("button", { class: "secondary-btn", type: "button" }, "Add");
    const takeBtn = h("button", { class: "secondary-btn", type: "button" }, "Remove");
    const setBtn = h("button", { class: "secondary-btn", type: "button" }, "Set to");
    for (const [button, mode, sign, verb] of [[addBtn, "add", 1, "Add"], [takeBtn, "add", -1, "Remove"], [setBtn, "set", 1, "Set credits to"]]) {
      button.addEventListener("click", () => {
        const data = money(button, mode, sign);
        if (!data) return;
        run(button, `${verb} ${Number(amount.value).toLocaleString()} credits`,
          () => call("credits", { id, ...data, reason: reason.value }), "Credits updated.")();
      });
    }
    const plan = h("select", {}, ["social", "bio", "proposal", "clients", "all"].map(p => h("option", { value: p }, p)));
    const days = h("input", { type: "number", value: "30", min: "1", max: "365", inputmode: "numeric" });
    const planCredits = h("input", { type: "number", value: "0", min: "0", inputmode: "numeric", placeholder: "Plan credits" });
    const grant = h("button", { class: "secondary-btn", type: "button" }, "Give plan");
    grant.addEventListener("click", () => run(grant, `Give ${plan.value} plan for ${days.value} days with ${planCredits.value} credits`,
      () => call("plan_grant", { id, plan: plan.value, days: Number(days.value), credits: Number(planCredits.value) }), "Plan given.")());
    const activePlans = Object.entries(u.pro || {}).filter(([, b]) => new Date(b.until) > new Date());
    const blockReason = h("input", { type: "text", placeholder: "Reason", maxlength: "200", value: u.blocked_reason || "" });
    const blockBtn = h("button", { class: "secondary-btn danger-btn", type: "button", disabled: u.is_admin }, u.blocked ? "Unblock" : "Block");
    blockBtn.addEventListener("click", () => run(blockBtn, u.blocked ? "Unblock this account" : "Block this account",
      () => call("block", { id, blocked: !u.blocked, reason: blockReason.value }), u.blocked ? "Unblocked." : "Blocked.")());
    const unl = h("button", { class: "secondary-btn", type: "button" }, u.is_pro ? "Turn unlimited off" : "Turn unlimited on");
    unl.addEventListener("click", () => run(unl, u.is_pro ? "Turn unlimited OFF" : "Turn unlimited ON",
      () => call("unlimited", { id, value: !u.is_pro }), "Saved.")());

    fill(body, 
      h("div", { class: "a-card" },
        h("h4", {}, u.email),
        h("small", {}, `Joined ${fmtDate(u.created_at)} · last seen ${fmtDate(u.last_sign_in_at)}`),
        h("p", {}, `${Number(u.credits_remaining).toLocaleString()} bought or free credits · ${u.clients} clients · ${u.history} saved results · ${u.messages} messages`),
        h("div", { class: "chips" },
          u.is_pro ? h("span", { class: "chip good" }, "Unlimited") : null,
          activePlans.map(([n, b]) => h("span", { class: "chip good" }, `${n} · ${b.credits} credits · until ${new Date(b.until).toLocaleDateString()}`)),
          u.blocked ? h("span", { class: "chip bad" }, "Blocked: " + (u.blocked_reason || "no reason")) : null,
          u.is_admin ? h("span", { class: "chip" }, "Admin") : null),
        h("div", { class: "a-row" }, h("button", { class: "secondary-btn", onclick: () => { threadUser = id; tab = "support"; appScreen(); } }, "Messages"))),
      h("div", { class: "a-card" }, h("h4", {}, "Credits"), h("div", { class: "a-row" }, amount, addBtn, takeBtn, setBtn), reason),
      h("div", { class: "a-card" }, h("h4", {}, "Pro plan"),
        h("div", { class: "a-row" }, plan, days, planCredits, grant),
        activePlans.map(([n]) => h("div", { class: "a-row" }, h("span", {}, n),
          (() => { const b = h("button", { class: "secondary-btn danger-btn", type: "button" }, "Remove " + n);
            b.addEventListener("click", () => run(b, `Remove the ${n} plan`, () => call("plan_remove", { id, plan: n }), "Plan removed.")()); return b; })())),
        h("div", { class: "a-row" }, unl)),
      h("div", { class: "a-card" }, h("h4", {}, "Block"), h("div", { class: "a-row" }, blockReason, blockBtn),
        h("p", { class: "a-note" }, "A blocked person can still log in and message support, but cannot generate or buy.")),
      out,
      h("div", { class: "a-card" }, h("h4", {}, "Payments"), !payments.length ? h("small", {}, "None") : payments.map(p =>
        h("div", { class: "a-row" }, h("small", {}, `${new Date(p.created_at).toLocaleDateString()} · ${p.product} · ${fmtMoney(p.amount, p.currency)} · ${p.credits} credits`),
          h("span", { class: "chip " + (p.status === "paid" ? "good" : "") }, p.status)))),
      h("div", { class: "a-card" }, h("h4", {}, "Recent use"), !usage.length ? h("small", {}, "None") : usage.map(x =>
        h("small", { style: "display:block" }, `${new Date(x.created_at).toLocaleString()} · ${x.tool} · ${x.cost} from ${x.source} · ${x.status}`))));
  });
  render();
}

// Payments
let payFilter = "all";
function paymentsTab(pane) {
  const filter = h("select", { onchange: () => { payFilter = filter.value; render(); } },
    ["all", "pending", "paid"].map(v => h("option", { value: v, selected: v === payFilter }, v === "all" ? "All" : v[0].toUpperCase() + v.slice(1))));
  const list = h("div");
  fill(pane, h("div", { class: "a-row" }, filter), list);
  render = () => guard(pane, async () => {
    const { payments } = await call("payments", { status: payFilter });
    fill(list, !payments.length ? h("p", { class: "muted" }, "No payments.") : null,
      payments.map(p => {
        const out = message("");
        const check = h("button", { class: "secondary-btn", type: "button" }, "Check with Flutterwave");
        check.addEventListener("click", () => act(check, out, async () => {
          const { result } = await call("recheck", { tx_ref: p.tx_ref });
          if (result !== "paid") throw new Error("Flutterwave has not confirmed this payment.");
          await render();
        }, "Confirmed. Credits added."));
        return h("div", { class: "a-card" },
          h("h4", {}, `${fmtMoney(p.amount, p.currency)} · ${p.product}`),
          h("small", {}, `${p.email || "deleted user"} · ${fmtDate(p.created_at)}`),
          h("div", { class: "chips" }, h("span", { class: "chip " + (p.status === "paid" ? "good" : "") }, p.status),
            h("span", { class: "chip" }, `${p.credits} credits`), h("span", { class: "chip" }, p.tx_ref.slice(0, 12) + "…")),
          p.status === "paid" ? null : h("div", { class: "a-row" }, check), out);
      }));
  });
  render();
}

// Prices
const PRICE_LABELS = { pack100: "100-credit pack", social: "Social Media Pro", bio: "Bio Optimizer Pro",
  proposal: "Proposal Writer Pro", clients: "Client Tracker Pro", all: "All-tools Pro", credit: "One custom credit" };
function pricesTab(pane) {
  fill(pane, h("p", { class: "muted" }, "Loading…"));
  render = null;
  guard(pane, async () => {
    const { prices } = await call("prices");
    fill(pane, 
      h("p", { class: "a-note" }, "New payments use these prices straight away. The app shows them the next time it opens. How many credits each plan gives is fixed in the server."),
      prices.map(row => {
        const ngn = h("input", { type: "number", step: "any", value: row.ngn, inputmode: "decimal" });
        const usd = h("input", { type: "number", step: "any", value: row.usd, inputmode: "decimal" });
        const out = message("");
        const save = h("button", { class: "secondary-btn", type: "button" }, "Save");
        save.addEventListener("click", () => {
          if (!confirm(`Change ${PRICE_LABELS[row.key] || row.key} to ₦${ngn.value} and $${usd.value}?`)) return;
          act(save, out, () => call("price_set", { key: row.key, ngn: Number(ngn.value), usd: Number(usd.value) }), "Saved.");
        });
        return h("div", { class: "a-card" }, h("h4", {}, PRICE_LABELS[row.key] || row.key),
          h("div", { class: "a-row" }, h("label", {}, "₦"), ngn, h("label", {}, "$"), usd, save), out);
      }));
  });
}

// Support inbox
let threadUser = null;
function supportTab(pane) {
  if (threadUser) return threadView(pane, threadUser);
  const list = h("div");
  fill(pane, list);
  render = () => guard(pane, async () => {
    const { threads } = await call("threads");
    supportUnread = threads.reduce((sum, t) => sum + Number(t.unread), 0);
    fill(list, !threads.length ? h("p", { class: "muted" }, "No messages yet.") : null,
      threads.map(t => h("div", { class: "a-card tap", onclick: () => { threadUser = t.user_id; appScreen(); } },
        h("h4", {}, t.email || "deleted user", Number(t.unread) ? h("span", { class: "chip bad", style: "margin-left:8px" }, t.unread + " new") : null),
        h("small", {}, (t.last_sender === "admin" ? "You: " : "") + String(t.last_body).slice(0, 120)),
        h("div", {}, h("small", {}, fmtDate(t.last_at))))));
  });
  render();
}

function threadView(pane, id) {
  const box = h("div");
  const text = h("textarea", { rows: "3", maxlength: "2000", placeholder: "Write a reply" });
  const out = message("");
  const send = h("button", { class: "primary-btn", type: "button" }, "Send reply");
  send.addEventListener("click", () => {
    if (!text.value.trim()) { out.textContent = "Write a reply first."; return; }
    act(send, out, async () => { await call("reply", { id, text: text.value }); text.value = ""; await load(); }, "Sent.");
  });
  fill(pane, 
    h("button", { class: "text-link", onclick: () => { threadUser = null; appScreen(); } }, "← All messages"),
    box, h("div", { class: "a-card" }, text, send, out));
  const load = () => guard(pane, async () => {
    const { messages, email } = await call("thread", { id });
    fill(box, h("h3", {}, email || "User"),
      messages.map(m => h("div", { class: "a-card" }, h("small", {}, (m.sender === "admin" ? "You" : "User") + " · " + fmtDate(m.created_at)),
        h("div", { class: "a-msg " + m.sender }, m.body))));
  });
  render = () => { if (!text.value) load(); };
  load();
}

// Audit log
function auditTab(pane) {
  render = () => guard(pane, async () => {
    const { audit } = await call("audit");
    fill(pane, !audit.length ? h("p", { class: "muted" }, "Nothing yet.") : null,
      audit.map(a => h("div", { class: "a-card" },
        h("h4", {}, a.action, a.ok ? null : h("span", { class: "chip bad", style: "margin-left:8px" }, "failed")),
        h("small", {}, fmtDate(a.created_at) + (a.target ? " · " + a.target : "")),
        Object.keys(a.details || {}).length ? h("div", {}, h("small", {}, JSON.stringify(a.details))) : null)));
  });
  render();
}

start();
