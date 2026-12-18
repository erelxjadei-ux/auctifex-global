/* © 2026 AUCTIFEX. All rights reserved. */
// Admin area. This page holds no master key. Every request goes to the admin function,
// which checks the login, the admins list and the admin password before it does anything.
const SUPABASE_URL = "https://cbveezxuiypsgfynifgb.supabase.co";
const SUPABASE_KEY = "sb_publishable_xWJ62kVBKhk8nCb2gxvVfw_1pDdj076";
const ADMIN_FUNCTION = "hyper-worker";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const root = document.getElementById("adminRoot");
const lockBtn = document.getElementById("lockBtn");
const PLANS = ["social", "bio", "proposal", "clients", "all"];

let session = null;
try { session = sessionStorage.getItem("auc_admin") || null; } catch {}
let tab = "dashboard";
let refresher = null;
let render = null; // redraws the screen that is open

// What each screen is showing
const view = { userFilter: "all", userQuery: "", userPage: 0, openUser: null, payFilter: "all", threadUser: null, note: "" };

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
const fmtDay = value => (value ? new Date(value).toLocaleDateString() : "");
const num = value => Number(value || 0).toLocaleString();
const fmtMoney = (amount, currency) =>
  (currency === "USD" ? "$" : "₦") + Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
const message = (text, good) => h("p", { class: "message " + (good ? "success" : ""), role: "status" }, text || "");
const button = (label, onclick, kind = "secondary-btn") => h("button", { type: "button", class: kind, onclick }, label);

class Locked extends Error {}

async function call(action, data = {}) {
  const { data: result, error } = await sb.functions.invoke(ADMIN_FUNCTION, { body: { action, session, ...data } });
  if (error) {
    let info = {}, status = 0;
    try { status = error.context.status; info = await error.context.json(); } catch {}
    if (info.locked) {
      session = null;
      try { sessionStorage.removeItem("auc_admin"); } catch {}
      throw new Locked(info.error);
    }
    const hint = status === 404 ? "The function " + ADMIN_FUNCTION + " was not found. Check its address in Supabase."
      : status === 401 || status === 403 ? "Supabase refused the request (" + status + "). Log out, log in again and retry."
      : status >= 500 ? "The function crashed (" + status + "). Check its logs in Supabase."
      : "Could not reach the function. Check your connection (" + (error.name || "error") + ").";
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

// Runs a call on a button and shows the result or the problem in a message element
async function act(btn, out, work, good) {
  btn.disabled = true;
  try {
    await work();
    if (good !== null) out.textContent = good || "Done."; // null: the work wrote its own message
    out.className = "message success";
  } catch (error) {
    if (error instanceof Locked) return start();
    out.textContent = error.message;
    out.className = "message";
  } finally {
    btn.disabled = false;
  }
}

async function guard(pane, work) {
  try { await work(); } catch (error) {
    if (error instanceof Locked) return start();
    fill(pane, message(error.message));
  }
}

// Spreadsheet file of the rows on screen. Cells that start with = + - @ are made safe for Excel.
function downloadCsv(name, rows) {
  const cell = value => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const csv = rows.map(row => row.map(cell).join(",")).join("\n");
  if (window.AndroidFiles) {
    window.AndroidFiles.saveFile(name, "text/csv", btoa(unescape(encodeURIComponent(csv))), false);
    return;
  }
  const link = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: name });
  document.body.append(link);
  link.click();
  link.remove();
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
const TABS = [["dashboard", "Dashboard"], ["users", "Users"], ["payments", "Payments"], ["activity", "Activity"],
  ["prices", "Prices"], ["support", "Support"], ["announce", "Announce"], ["audit", "Log"]];
let supportUnread = 0;

// Jump to a tab, optionally with filters set (used by the dashboard tiles)
function nav(name, options = {}) {
  tab = name;
  view.openUser = null;
  view.threadUser = null;
  Object.assign(view, options);
  appScreen();
}

function appScreen() {
  lockBtn.classList.remove("hidden");
  const bar = h("div", { class: "a-tabs" }, TABS.map(([id, label]) =>
    h("button", { type: "button", "data-tab": id, class: id === tab ? "on" : "", onclick: () => nav(id) },
      label, id === "support" && supportUnread ? h("span", { class: "dot" }, supportUnread) : null)));
  const pane = h("div", { id: "pane" });
  fill(root, bar, pane);
  render = null;
  ({ dashboard, users: usersTab, payments: paymentsTab, activity: activityTab, prices: pricesTab,
    support: supportTab, announce: announceTab, audit: auditTab })[tab](pane);
  clearInterval(refresher);
  // Live view: refresh every 15 seconds, but never while someone is typing
  refresher = setInterval(() => {
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!typing && render && !document.hidden) render();
  }, 15000);
}

function setUnread(count) {
  supportUnread = Number(count) || 0;
  const tabButton = document.querySelector('.a-tabs [data-tab="support"]');
  if (!tabButton) return;
  tabButton.querySelector(".dot")?.remove();
  if (supportUnread) tabButton.append(h("span", { class: "dot" }, supportUnread));
}

// ---------- Dashboard ----------
function barChart(title, days, key, format) {
  const max = Math.max(1, ...days.map(d => Number(d[key])));
  return h("div", { class: "a-card" },
    h("h4", {}, title),
    h("div", { class: "bars" }, days.map(d => {
      const value = Number(d[key]);
      return h("div", { class: "bar-col", title: `${fmtDay(d.day)}: ${format(value)}` },
        h("div", { class: "bar", style: `height:${Math.max(value ? 4 : 1, (value / max) * 100)}%` }),
        h("small", {}, new Date(d.day).getUTCDate()));
    })),
    h("small", { class: "muted" }, `Last ${days.length} days. Today: ${format(Number(days.at(-1)?.[key] || 0))}`));
}

function dashboard(pane) {
  render = () => guard(pane, async () => {
    const [{ stats }, { days }] = await Promise.all([call("stats"), call("daily")]);
    const tile = (label, value, go) => h("button", { type: "button", class: "tile", onclick: go },
      h("small", {}, label), h("b", {}, value));
    fill(pane,
      h("p", { class: "a-note" }, "Tap any number to see the list behind it."),
      h("div", { class: "tiles" },
        tile("Users", num(stats.users_total), () => nav("users", { userFilter: "all", userQuery: "", userPage: 0 })),
        tile("New today", num(stats.users_today), () => nav("users", { userFilter: "today", userQuery: "", userPage: 0 })),
        tile("Active this week", num(stats.users_active_week), () => nav("users", { userFilter: "active", userQuery: "", userPage: 0 })),
        tile("Active Pro plans", num(stats.pro_active), () => nav("users", { userFilter: "pro", userQuery: "", userPage: 0 })),
        tile("Revenue (₦)", "₦" + num(stats.revenue_ngn), () => nav("payments", { payFilter: "paid" })),
        tile("Revenue ($)", "$" + num(stats.revenue_usd), () => nav("payments", { payFilter: "paid" })),
        tile("Today (₦)", "₦" + num(stats.revenue_today_ngn), () => nav("payments", { payFilter: "paid" })),
        tile("Today ($)", "$" + num(stats.revenue_today_usd), () => nav("payments", { payFilter: "paid" })),
        tile("Paid orders", num(stats.paid_count), () => nav("payments", { payFilter: "paid" })),
        tile("Waiting payments", num(stats.pending_payments), () => nav("payments", { payFilter: "pending" })),
        tile("Results today", num(stats.generations_today), () => nav("activity")),
        tile("Credits used today", num(stats.credits_used_today), () => nav("activity")),
        tile("Credits held by users", num(stats.credits_outstanding), () => nav("users", { userFilter: "all", userQuery: "", userPage: 0 })),
        tile("Blocked accounts", num(stats.blocked), () => nav("users", { userFilter: "blocked", userQuery: "", userPage: 0 })),
        tile("Unread messages", num(stats.support_unread), () => nav("support")),
        tile("Test payments", num(stats.test_payments), () => nav("payments", { payFilter: "test" }))),
      barChart("New users per day", days, "signups", num),
      barChart("Revenue per day (₦)", days, "revenue_ngn", v => "₦" + num(v)),
      barChart("Results per day", days, "generations", num),
      h("p", { class: "a-note" }, "Test payments are left out of revenue. Updates every 15 seconds. Updated " + new Date().toLocaleTimeString() + "."));
    setUnread(stats.support_unread);
  });
  render();
}

// ---------- Users ----------
const FILTERS = [["all", "All"], ["today", "New today"], ["active", "Active 7 days"], ["pro", "Pro"], ["blocked", "Blocked"]];

function usersTab(pane) {
  if (view.openUser) return userDetail(pane, view.openUser);
  const planChips = u => {
    const chips = [];
    if (u.is_pro) chips.push(h("span", { class: "chip good" }, "Unlimited"));
    for (const [name, bucket] of Object.entries(u.pro || {})) {
      if (new Date(bucket.until) > new Date()) chips.push(h("span", { class: "chip good" }, `${name} · ${bucket.credits}`));
    }
    if (u.blocked) chips.push(h("span", { class: "chip bad" }, "Blocked"));
    return h("div", { class: "chips" }, chips);
  };
  const search = h("input", { type: "search", placeholder: "Search by email", value: view.userQuery });
  const list = h("div");
  let latest = [];
  const form = h("form", { class: "a-search", onsubmit: event => { event.preventDefault(); view.userQuery = search.value.trim(); view.userPage = 0; render(); } },
    search, h("button", { class: "secondary-btn", type: "submit" }, "Search"));
  const filters = h("div", { class: "chips filters" }, FILTERS.map(([id, label]) =>
    h("button", { type: "button", class: "chip pick" + (view.userFilter === id ? " on" : ""),
      onclick: () => { view.userFilter = id; view.userPage = 0; appScreen(); } }, label)));
  const csv = button("Download CSV", () => downloadCsv("users.csv", [["email", "joined", "last_sign_in", "credits", "unlimited", "blocked", "plans"],
    ...latest.map(u => [u.email, u.created_at, u.last_sign_in_at, u.credits_remaining, u.is_pro, u.blocked, Object.keys(u.pro || {}).join(" ")])]));
  fill(pane, form, filters, list);
  render = () => guard(pane, async () => {
    const { users } = await call("users", { q: view.userQuery, page: view.userPage, filter: view.userFilter });
    latest = users;
    fill(list,
      !users.length ? h("p", { class: "muted" }, "No users found.") : null,
      users.map(u => h("div", { class: "a-card tap", onclick: () => { view.openUser = u.id; appScreen(); } },
        h("h4", {}, u.email),
        h("small", {}, `${num(u.credits_remaining)} credits · joined ${fmtDay(u.created_at)} · last seen ${fmtDay(u.last_sign_in_at) || "never"}`),
        planChips(u))),
      h("div", { class: "a-row" },
        view.userPage > 0 ? button("← Newer", () => { view.userPage--; render(); }) : null,
        users.length === 30 ? button("Older →", () => { view.userPage++; render(); }) : null,
        users.length ? csv : null));
  });
  render();
}

// One field row in the editor
const field = (label, control, hint) => h("div", { class: "f-row" },
  h("label", {}, label), h("div", { class: "f-ctl" }, control, hint ? h("small", { class: "muted" }, hint) : null));
const yesNo = value => h("select", {}, [["no", "No"], ["yes", "Yes"]].map(([v, l]) => h("option", { value: v, selected: (v === "yes") === value }, l)));
const dayOf = iso => (iso ? new Date(iso).toISOString().slice(0, 10) : "");

function userDetail(pane, id) {
  const body = h("div");
  fill(pane, button("← All users", () => { view.openUser = null; appScreen(); }, "text-link"), body);
  render = () => guard(pane, async () => {
    const { user: u, payments, usage } = await call("user", { id });
    const out = message(view.note, true);
    view.note = "";

    // Editable fields, like a table editor. Only what changed is sent.
    const credits = h("input", { type: "number", min: "0", inputmode: "numeric", value: u.credits_remaining });
    const unlimited = yesNo(u.is_pro);
    const blocked = yesNo(u.blocked);
    blocked.disabled = u.is_admin;
    const reason = h("input", { type: "text", maxlength: "200", value: u.blocked_reason || "", placeholder: "Why" });
    const planInputs = PLANS.map(name => {
      const bucket = u.pro?.[name];
      return {
        name, bucket,
        until: h("input", { type: "date", value: bucket ? dayOf(bucket.until) : "" }),
        credits: h("input", { type: "number", min: "0", inputmode: "numeric", value: bucket ? bucket.credits : "", placeholder: "Credits" }),
      };
    });
    const note = h("input", { type: "text", maxlength: "200", placeholder: "Note for the log (optional)" });
    const save = button("Save changes", null, "primary-btn");
    save.addEventListener("click", () => {
      const fields = {}, lines = [];
      if (Number(credits.value) !== Number(u.credits_remaining)) { fields.credits_remaining = Number(credits.value); lines.push(`Credits: ${u.credits_remaining} → ${credits.value}`); }
      if ((unlimited.value === "yes") !== u.is_pro) { fields.is_pro = unlimited.value === "yes"; lines.push(`Unlimited: ${fields.is_pro ? "on" : "off"}`); }
      if ((blocked.value === "yes") !== u.blocked) { fields.blocked = blocked.value === "yes"; lines.push(fields.blocked ? "BLOCK this account" : "Unblock this account"); }
      if (blocked.value === "yes" && reason.value !== (u.blocked_reason || "")) { fields.blocked = true; fields.blocked_reason = reason.value; lines.push("Block reason changed"); }
      const pro = {};
      for (const p of planInputs) {
        const hadDate = p.bucket ? dayOf(p.bucket.until) : "", hadCredits = p.bucket ? String(p.bucket.credits) : "";
        if (p.until.value === hadDate && p.credits.value === hadCredits) continue;
        if (!p.until.value) { pro[p.name] = null; lines.push(`Remove ${p.name} plan`); continue; }
        const until = p.until.value === hadDate ? p.bucket.until : p.until.value + "T23:59:59Z";
        pro[p.name] = { until, credits: Number(p.credits.value || 0) };
        lines.push(`${p.name} plan: until ${p.until.value}, ${p.credits.value || 0} credits`);
      }
      if (Object.keys(pro).length) fields.pro = pro;
      if (!lines.length) { out.textContent = "Nothing changed."; out.className = "message"; return; }
      if (!confirm(`Save these changes?\n\n${u.email}\n\n${lines.join("\n")}`)) return;
      act(save, out, async () => { await call("user_update", { id, fields, reason: note.value }); view.note = "Saved."; await render(); }, "Saved.");
    });

    // Quick add or remove
    const amount = h("input", { type: "number", inputmode: "numeric", placeholder: "Amount", min: "1" });
    const quick = (label, sign) => button(label, () => {
      const n = Number(amount.value);
      if (!Number.isInteger(n) || n < 1) { out.textContent = "Enter a whole number of credits."; out.className = "message"; return; }
      if (!confirm(`${label} ${num(n)} credits\n\n${u.email}`)) return;
      act(quickRow, out, async () => { await call("credits", { id, amount: sign * n, mode: "add", reason: note.value }); view.note = "Credits updated."; await render(); }, "Credits updated.");
    });
    const quickRow = h("div", { class: "a-row" }, amount, quick("Add", 1), quick("Remove", -1));

    // Delete account
    const sure = h("input", { type: "text", placeholder: "Type their email to confirm", autocomplete: "off" });
    const del = button("Delete account", null, "secondary-btn danger-btn");
    del.disabled = u.is_admin;
    del.addEventListener("click", () => {
      if (!confirm(`Permanently delete ${u.email} and everything they own (history, clients, payments, messages)?\n\nThis cannot be undone.`)) return;
      act(del, out, async () => { await call("delete_user", { id, confirm: sure.value }); view.openUser = null; appScreen(); }, "Deleted.");
    });

    fill(body,
      h("div", { class: "a-card" },
        h("h4", {}, u.email),
        h("div", { class: "chips" },
          u.is_pro ? h("span", { class: "chip good" }, "Unlimited") : null,
          u.blocked ? h("span", { class: "chip bad" }, "Blocked") : null,
          u.is_admin ? h("span", { class: "chip" }, "Admin") : null,
          !u.confirmed ? h("span", { class: "chip bad" }, "Email not confirmed") : null,
          !u.has_profile ? h("span", { class: "chip bad" }, "No profile row") : null),
        h("small", {}, `${u.clients} clients · ${u.history} saved results · ${u.messages} messages`),
        h("div", { class: "a-row" },
          button("Messages", () => nav("support", { threadUser: id })),
          button("Copy ID", () => navigator.clipboard?.writeText(id)))),
      h("div", { class: "a-card" }, h("h4", {}, "Details"),
        field("Email", h("input", { value: u.email, readonly: true })),
        field("User ID", h("input", { value: id, readonly: true })),
        field("Joined", h("input", { value: fmtDate(u.created_at), readonly: true })),
        field("Last seen", h("input", { value: fmtDate(u.last_sign_in_at), readonly: true })),
        field("Credits", credits, "Bought or free credits"),
        field("Unlimited", unlimited, "Pro without limits"),
        field("Blocked", blocked, u.is_admin ? "Admins cannot be blocked" : "Blocked people cannot generate or buy"),
        field("Block reason", reason),
        planInputs.map(p => field(p.name + " plan", h("div", { class: "f-pair" }, p.until, p.credits), "Ends on · credits left. Clear the date to remove the plan.")),
        field("Log note", note),
        h("div", { class: "a-row" }, save, button("Undo edits", () => render()))),
      out,
      h("div", { class: "a-card" }, h("h4", {}, "Quick credits"), quickRow),
      h("div", { class: "a-card" }, h("h4", {}, "Payments"), !payments.length ? h("small", {}, "None") : payments.map(p =>
        h("div", { class: "a-row" }, h("small", {}, `${fmtDay(p.created_at)} · ${p.product} · ${fmtMoney(p.amount, p.currency)} · ${p.credits} credits`),
          h("span", { class: "chip " + (p.status === "paid" ? "good" : "") }, p.status), p.test ? h("span", { class: "chip" }, "test") : null))),
      h("div", { class: "a-card" }, h("h4", {}, "Recent use"), !usage.length ? h("small", {}, "None") : usage.map(x =>
        h("small", { class: "block" }, `${fmtDate(x.created_at)} · ${x.tool} · ${x.cost} from ${x.source} · ${x.status}`))),
      h("div", { class: "a-card danger" }, h("h4", {}, "Delete account"),
        h("p", { class: "a-note" }, "Removes the account and everything it owns for good."), h("div", { class: "a-row" }, sure, del)));
  });
  render();
}

// ---------- Payments ----------
function paymentsTab(pane) {
  const filter = h("select", { onchange: () => { view.payFilter = filter.value; render(); } },
    [["all", "All"], ["paid", "Paid"], ["pending", "Waiting"], ["test", "Test"]].map(([v, l]) => h("option", { value: v, selected: v === view.payFilter }, l)));
  const list = h("div");
  const tools = h("div");
  let latest = [];
  const csv = button("Download CSV", () => downloadCsv("payments.csv", [["date", "email", "product", "amount", "currency", "credits", "status", "test", "reference"],
    ...latest.map(p => [p.created_at, p.email, p.product, p.amount, p.currency, p.credits, p.status, p.test, p.tx_ref])]));
  fill(pane, h("div", { class: "a-row" }, filter, csv), tools, list);

  // Test payments: preview, then mark, then delete only the marked ones
  const testTools = testCount => {
    const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const when = h("input", { type: "datetime-local", value: nowLocal });
    const out = message(view.note, true);
    view.note = "";
    const apply = h("div");
    const iso = () => new Date(when.value).toISOString();
    const preview = button("Preview", () => act(preview, out, async () => {
      const { result } = await call("payments_mark", { before: iso(), apply: false });
      fill(apply);
      if (!result.count) { out.textContent = "No payments up to that time."; out.className = "message"; return; }
      out.textContent = `${result.count} payments up to then: ₦${num(result.total_ngn)} and $${num(result.total_usd)}.`;
      out.className = "message success";
      fill(apply, button(`Mark these ${result.count} as test`, () => {
        if (!confirm(`Mark ${result.count} payments (₦${num(result.total_ngn)}, $${num(result.total_usd)}) as TEST?\n\nThey are left out of revenue. Nothing is deleted yet.`)) return;
        act(apply, out, async () => { await call("payments_mark", { before: iso(), apply: true }); view.note = "Marked as test. Nothing is deleted yet."; await render(); }, "Marked as test.");
      }, "secondary-btn"));
    }, null));
    const wipe = button(`Delete ${testCount} test payments`, () => {
      if (prompt(`This permanently deletes ${testCount} payments marked as test. Real payments are not touched.\n\nType DELETE to continue.`) !== "DELETE") return;
      act(wipe, out, async () => { const { deleted } = await call("payments_delete_test", { confirm: "DELETE" }); view.note = deleted + " test payments deleted."; await render(); }, "Test payments deleted.");
    }, "secondary-btn danger-btn");
    wipe.disabled = !testCount;
    return h("div", { class: "a-card" }, h("h4", {}, "Clear test payments"),
      h("p", { class: "a-note" }, "1. Pick the time your testing ended. 2. Preview. 3. Mark as test. 4. Delete the marked ones. Credits already given stay on accounts; change them in Users."),
      h("div", { class: "a-row" }, when, preview), apply, out, h("div", { class: "a-row" }, wipe));
  };

  render = () => guard(pane, async () => {
    const [{ payments }, { payments: tests }] = await Promise.all([
      call("payments", { status: view.payFilter }), call("payments", { status: "test" })]);
    latest = payments;
    fill(tools, testTools(tests.length));
    fill(list, !payments.length ? h("p", { class: "muted" }, "No payments.") : null,
      payments.map(p => {
        const out = message("");
        const check = button("Check with Flutterwave", () => act(check, out, async () => {
          const { result } = await call("recheck", { tx_ref: p.tx_ref });
          if (result !== "paid") throw new Error("Flutterwave has not confirmed this payment.");
          await render();
        }, "Confirmed. Credits added."));
        const flag = button(p.test ? "Not a test" : "Mark as test", () => act(flag, out, async () => {
          await call("payment_test", { tx_ref: p.tx_ref, test: !p.test }); await render();
        }, "Saved."));
        return h("div", { class: "a-card" },
          h("h4", {}, `${fmtMoney(p.amount, p.currency)} · ${p.product}`),
          h("small", {}, `${p.email || "deleted user"} · ${fmtDate(p.created_at)}`),
          h("div", { class: "chips" }, h("span", { class: "chip " + (p.status === "paid" ? "good" : "") }, p.status),
            p.test ? h("span", { class: "chip bad" }, "test") : null,
            h("span", { class: "chip" }, `${p.credits} credits`), h("span", { class: "chip" }, p.tx_ref.slice(0, 12) + "…")),
          h("div", { class: "a-row" }, p.status === "paid" ? null : check, flag), out);
      }));
  });
  render();
}

// ---------- Activity ----------
function activityTab(pane) {
  render = () => guard(pane, async () => {
    const { activity } = await call("activity");
    fill(pane, h("p", { class: "a-note" }, "The latest 100 uses across all users."),
      !activity.length ? h("p", { class: "muted" }, "Nothing yet.") : null,
      activity.map(a => h("div", { class: "a-card" },
        h("h4", {}, `${a.tool} · ${a.cost} credit${a.cost === 1 ? "" : "s"}`),
        h("small", {}, `${a.email || "deleted user"} · ${fmtDate(a.created_at)}`),
        h("div", { class: "chips" }, h("span", { class: "chip" }, a.source), h("span", { class: "chip " + (a.status === "completed" ? "good" : "bad") }, a.status)))));
  });
  render();
}

// ---------- Prices ----------
const PRICE_LABELS = { pack100: "100-credit pack", social: "Social Media Pro", bio: "Bio Optimizer Pro",
  proposal: "Proposal Writer Pro", clients: "Client Tracker Pro", all: "All-tools Pro", credit: "One custom credit" };
function pricesTab(pane) {
  fill(pane, h("p", { class: "muted" }, "Loading…"));
  guard(pane, async () => {
    const { prices } = await call("prices");
    fill(pane,
      h("p", { class: "a-note" }, "New payments use these prices straight away. The app shows them the next time it opens. How many credits each plan gives is fixed in the server."),
      prices.map(row => {
        const ngn = h("input", { type: "number", step: "any", value: row.ngn, inputmode: "decimal" });
        const usd = h("input", { type: "number", step: "any", value: row.usd, inputmode: "decimal" });
        const out = message("");
        const save = button("Save", null);
        save.addEventListener("click", () => {
          if (!confirm(`Change ${PRICE_LABELS[row.key] || row.key} to ₦${ngn.value} and $${usd.value}?`)) return;
          act(save, out, () => call("price_set", { key: row.key, ngn: Number(ngn.value), usd: Number(usd.value) }), "Saved.");
        });
        return h("div", { class: "a-card" }, h("h4", {}, PRICE_LABELS[row.key] || row.key),
          h("div", { class: "a-row" }, h("label", {}, "₦"), ngn, h("label", {}, "$"), usd, save), out);
      }));
  });
}

// ---------- Support inbox ----------
function supportTab(pane) {
  if (view.threadUser) return threadView(pane, view.threadUser);
  const list = h("div");
  fill(pane, list);
  render = () => guard(pane, async () => {
    const { threads } = await call("threads");
    setUnread(threads.reduce((sum, t) => sum + Number(t.unread), 0));
    fill(list, !threads.length ? h("p", { class: "muted" }, "No messages yet.") : null,
      threads.map(t => h("div", { class: "a-card tap", onclick: () => { view.threadUser = t.user_id; appScreen(); } },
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
  const send = button("Send reply", null, "primary-btn");
  send.addEventListener("click", () => {
    if (!text.value.trim()) { out.textContent = "Write a reply first."; out.className = "message"; return; }
    act(send, out, async () => { await call("reply", { id, text: text.value }); text.value = ""; await load(); }, "Sent.");
  });
  fill(pane,
    h("div", { class: "a-row" }, button("← All messages", () => { view.threadUser = null; appScreen(); }, "text-link"),
      button("Open user", () => nav("users", { openUser: id }))),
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

// ---------- Announcements ----------
function announceTab(pane) {
  render = () => guard(pane, async () => {
    const { announcements } = await call("announcements");
    const text = h("textarea", { rows: "3", maxlength: "300", placeholder: "Shown at the top of the app for everyone (300 characters)" });
    const out = message("");
    const post = button("Show to everyone", null, "primary-btn");
    post.addEventListener("click", () => {
      if (!text.value.trim()) { out.textContent = "Write the announcement first."; out.className = "message"; return; }
      if (!confirm("Show this message at the top of the app for everyone?\n\n" + text.value)) return;
      act(post, out, async () => { await call("announce", { text: text.value }); text.value = ""; await render(); }, "Live.");
    });
    const live = announcements.find(a => a.active);
    const clear = button("Hide it", () => act(clear, out, async () => { await call("announce_clear"); await render(); }, "Hidden."), "secondary-btn danger-btn");
    fill(pane,
      h("div", { class: "a-card" }, h("h4", {}, "Showing now"),
        live ? [h("p", { class: "a-msg" }, live.message), h("small", {}, "Since " + fmtDate(live.created_at)), h("div", { class: "a-row" }, clear)] : h("small", {}, "Nothing is showing.")),
      h("div", { class: "a-card" }, h("h4", {}, "New announcement"), text, post, out,
        h("p", { class: "a-note" }, "People can close it. A new one replaces the old one.")),
      h("div", { class: "a-card" }, h("h4", {}, "Earlier"), announcements.filter(a => !a.active).length
        ? announcements.filter(a => !a.active).map(a => h("small", { class: "block" }, fmtDay(a.created_at) + " · " + a.message)) : h("small", {}, "None")));
  });
  render();
}

// ---------- Audit log ----------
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
