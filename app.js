/* © 2026 AUCTIFEX. All rights reserved. */
const SUPABASE_URL = "https://cbveezxuiypsgfynifgb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_xWJ62kVBKhk8nCb2gxvVfw_1pDdj076";

let supabaseClient = null;
let currentUser = null;
let currentProfile = null;
let authMode = "login";
let activeTool = "home";

const $ = id => document.getElementById(id);

const authForm = $("authForm");
const authMessage = $("authMessage");
const authSubmit = $("authSubmit");

const platformTypes = {
  LinkedIn: [
    "LinkedIn post",
    "LinkedIn comment or reply",
    "Professional announcement",
    "Thought leadership post",
    "Career update",
    "Custom title"
  ],
  X: [
    "X post",
    "Reply",
    "Thread",
    "Announcement",
    "Short opinion",
    "Custom title"
  ],
  Instagram: [
    "Instagram caption",
    "Carousel content",
    "Reel caption",
    "Story text",
    "Hashtag suggestions",
    "Custom title"
  ],
  Facebook: [
    "Facebook post",
    "Page announcement",
    "Group post",
    "Comment or reply",
    "Promotional post",
    "Custom title"
  ],
  TikTok: [
    "Video hook",
    "Video caption",
    "Short video script",
    "Content idea",
    "Hashtag suggestions",
    "Custom title"
  ],
  YouTube: [
    "Video title",
    "Video description",
    "Shorts script",
    "Community post",
    "Video hook",
    "Custom title"
  ]
};

const toolConfigs = {
  social: {
    eyebrow: "SOCIAL MEDIA STUDIO",
    title: "Social Media Studio",
    description: "Create content for LinkedIn, X, Instagram, Facebook, TikTok and YouTube.",
    options: platformTypes.LinkedIn,
    label: "Describe the content you want",
    placeholder: "Describe your topic, audience, tone and key points..."
  },
  bio: {
    eyebrow: "PROFILE OPTIMIZATION",
    title: "Professional Bio Optimizer",
    description: "Improve your professional bio and communicate your value clearly.",
    options: [
      "Professional bio",
      "LinkedIn About section",
      "Freelancer profile",
      "Short social media bio",
      "Portfolio introduction",
      "Custom title"
    ],
    label: "Paste your current bio or describe yourself",
    placeholder: "Include your skills, experience, services and goals..."
  },
  proposal: {
    eyebrow: "PROPOSAL STUDIO",
    title: "Proposal Writer",
    description: "Create clear, professional proposals for potential clients.",
    options: [
      "Freelance project proposal",
      "Business proposal",
      "Service offer",
      "Project quotation outline",
      "Partnership proposal",
      "Custom title"
    ],
    label: "Describe the project and client requirements",
    placeholder: "Include the client's needs, your service, deliverables and timeline..."
  }
};

let currentBusiness = null;
let lastResult = null; // what the result box is showing, for refine and export
let editingClient = null;
let clientCache = [];
let historyCache = [];
let resultRaw = ""; // the plain text of the result, whatever is drawn on screen
let reminderCache = [];
let linksCache = []; // every linked account: { id, platform, handle }
let editingLink = null;
let editingId = null;
const APP_VERSION = "27 Dec 2026, build 18 (modes, links)";
let pendingLogin = null; // where to return after logging in

function showMessage(element, message, type = "error") {
  if (!element) return;
  element.textContent = message;
  element.className = "message " + type;
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";

  $("loginTab").classList.toggle("active", !signup);
  $("signupTab").classList.toggle("active", signup);

  $("authTitle").textContent = signup
    ? "Create your account"
    : "Welcome back";

  $("authDescription").textContent = signup
    ? "Create an account and receive 10 free credits and 5 free tries of each writing tool."
    : "Log in to continue to your workspace.";

  authSubmit.textContent = signup ? "Create account" : "Log in";
  $("password").autocomplete = signup ? "new-password" : "current-password";
  showMessage(authMessage, "");
}

$("loginTab").addEventListener("click", () => setAuthMode("login"));
$("signupTab").addEventListener("click", () => setAuthMode("signup"));

try {
  if (window.supabase && window.supabase.createClient) {
    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY
    );
  } else {
    showMessage(authMessage, "Connection library unavailable. Refresh the page.");
  }
} catch (error) {
  console.error(error);
  showMessage(authMessage, "Could not initialize the connection.");
}

// ---------- Pages ----------
const VIEWS = ["home", "auth", "history", "business", "plans", "settings", "support", "reminders", "accounts", "theme"];
const NEEDS_LOGIN = ["history", "business", "settings", "reminders", "accounts"];
const viewElement = view => $(view === "home" ? "workspaceView" : view + "View");

function showView(view) {
  if (NEEDS_LOGIN.includes(view) && !currentUser) view = "home";
  if (view === "auth" && currentUser && !recovering) view = "home";
  VIEWS.forEach(name => viewElement(name).classList.toggle("hidden", name !== view));
  const shown = viewElement(view);
  shown.classList.remove("page-in");
  void shown.offsetWidth; // restart the fade
  shown.classList.add("page-in");
  $("menuOverlay").classList.add("hidden");
  $("sheet").classList.add("hidden");
  $("balances").classList.add("hidden");
  window.scrollTo(0, 0);

  if (view === "history") loadHistory();
  if (view === "business") fillBusinessForm();
  if (view === "plans") updateAccountDisplay();
  if (view === "settings") fillSettings();
  if (view === "theme" && window.AucTheme) AucTheme.mount($("themeStudio"));
  if (view === "reminders") loadReminders();
  if (view === "accounts") { loadLinks(); $("accountsLock").classList.toggle("hidden", hasPostPro()); }
  if (view === "support") fillSupport();
  if (view === "home" && activeTool === "clients") renderClients();
}

// Uses the browser's history, so the phone's Back button works
function go(view) {
  if (history.state?.overlay) history.replaceState({ view }, "");
  else if (history.state?.view !== view) history.pushState({ view }, "");
  showView(view);
}

// Menu and pop-up sheets also take one Back press to close
const OVERLAYS = ["menuOverlay", "sheet", "balances", "postSheet", "shareSheet"];
let quietPop = false;
function openOverlay(id) {
  if ($(id).classList.contains("hidden")) {
    history.pushState({ view: history.state?.view || "home", overlay: true }, "");
  }
  $(id).classList.remove("hidden");
}
function closeOverlay(id) {
  const wasOpen = !$(id).classList.contains("hidden");
  $(id).classList.add("hidden");
  if (wasOpen && history.state?.overlay && OVERLAYS.every(name => $(name).classList.contains("hidden"))) {
    quietPop = true;
    history.back();
  }
}

window.addEventListener("popstate", event => {
  if (quietPop) { quietPop = false; return; }
  const open = OVERLAYS.filter(name => !$(name).classList.contains("hidden"));
  if (open.length) { open.forEach(name => $(name).classList.add("hidden")); return; }
  showView(event.state?.view || "home");
});

document.querySelectorAll(".back-btn").forEach(button => {
  button.addEventListener("click", () => {
    if (history.state?.view && history.state.view !== "home") history.back();
    else showView("home");
  });
});

// Guests can look around; the login screen appears only when an action needs it
function requireLogin(reason, returnTo = "home") {
  if (currentUser) return true;
  pendingLogin = { returnTo };
  setAuthMode("login");
  $("authDescription").textContent = reason;
  go("auth");
  return false;
}

function openLogin() {
  requireLogin("Log in to continue to your workspace.");
}

$("menuBtn").addEventListener("click", () => openOverlay("menuOverlay"));
$("menuClose").addEventListener("click", () => closeOverlay("menuOverlay"));
$("menuOverlay").addEventListener("click", event => {
  if (event.target === $("menuOverlay")) closeOverlay("menuOverlay");
});
$("menuLogin").addEventListener("click", openLogin);
$("headerBtn").addEventListener("click", () => currentUser ? openBalances() : openLogin());
$("balanceClose").addEventListener("click", () => closeOverlay("balances"));
$("balanceBuy").addEventListener("click", () => go("plans"));
$("balances").addEventListener("click", event => {
  if (event.target === $("balances")) closeOverlay("balances");
});

document.querySelectorAll("[data-view-open]").forEach(button => {
  button.addEventListener("click", () => {
    if (!requireLogin("Log in to make clips.", button.dataset.viewOpen)) return;
    go(button.dataset.viewOpen);
  });
});

document.querySelectorAll(".menu-list [data-view]").forEach(button => {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    if (NEEDS_LOGIN.includes(view) && !requireLogin("Log in to open this page.", view)) return;
    go(view);
  });
});

// ---------- Account ----------
const proBucket = name => {
  const bucket = currentProfile?.pro?.[name];
  return bucket && new Date(bucket.until) > new Date() ? bucket : null;
};
const hasClientPro = () =>
  Boolean(currentProfile?.is_pro || proBucket("clients") || proBucket("all"));
const PLAN_NAMES = {
  all: "All-tools Pro", social: "Social Media Pro", bio: "Bio Optimizer Pro",
  proposal: "Proposal Writer Pro", clients: "Client Tracker Pro", clips: "Clips Pro"
};

// The credit balances. Client Tracker Pro has no credits.
function creditBalances() {
  return [
    ["", "Bought and free credits", null],
    ["Social", "Social Media Pro", "social"],
    ["Bio", "Bio Optimizer Pro", "bio"],
    ["Proposal", "Proposal Writer Pro", "proposal"],
    ["Clips", "Clips Pro", "clips"],
    ["All", "All-tools Pro", "all"]
  ].map(([short, label, key]) => {
    const bucket = key && proBucket(key);
    return {
      short, label, key,
      credits: key ? bucket?.credits || 0 : currentProfile?.credits_remaining ?? 0,
      until: bucket ? new Date(bucket.until).toLocaleDateString() : ""
    };
  });
}

function drawBalances() {
  const list = $("balanceList");
  list.innerHTML = "";

  creditBalances().forEach(item => {
    const row = document.createElement("div");
    row.className = "balance-row";
    const name = document.createElement("span");
    name.textContent = item.label;
    const note = document.createElement("small");
    note.textContent = !item.key ? "No expiry" : item.until ? `Until ${item.until}` : "Not active";
    name.appendChild(note);
    const amount = document.createElement("strong");
    amount.textContent = currentProfile?.is_pro ? "Unlimited" : item.credits;
    row.append(name, amount);
    list.appendChild(row);
  });
}

async function openBalances() {
  drawBalances();
  openOverlay("balances");
  await loadProfile();
  drawBalances();
}

function updateAccountDisplay() {
  const signedIn = Boolean(currentUser);
  if (activeTool === "home") queueMicrotask(() => drawDashboard());
  $("logoutBtn").classList.toggle("hidden", !signedIn);
  $("menuLogin").classList.toggle("hidden", signedIn);
  $("followUpPro").classList.toggle("hidden", hasClientPro());
  $("clientFollowUp").disabled = !hasClientPro();

  if (!signedIn || !currentProfile) {
    $("headerBtn").textContent = signedIn ? "Credits" : "Log in";
    $("creditsNote").textContent = signedIn ? "" : "Create a free account to get 10 credits.";
    $("balanceText").textContent = "Log in to see your balance.";
    return;
  }

  const bought = currentProfile.credits_remaining ?? 0;
  const tool = ["clients", "home"].includes(activeTool) ? "social" : activeTool;
  const usable = bought + (proBucket(tool)?.credits || 0) + (proBucket("all")?.credits || 0);

  // The button shows whichever balance holds the most
  const top = creditBalances().reduce((best, item) => item.credits > best.credits ? item : best);
  $("headerBtn").textContent = currentProfile.is_pro
    ? "PRO"
    : `⚡ ${top.credits}${top.short ? " " + top.short : ""}`;
  $("creditsNote").textContent = currentProfile.is_pro
    ? "You have unlimited generation."
    : `${usable} credits available for this tool.`;

  const lines = [currentProfile.is_pro ? "Unlimited generation" : `${bought} credits (no expiry)`];
  for (const [key, label] of Object.entries(PLAN_NAMES)) {
    const bucket = proBucket(key);
    if (!bucket) continue;
    const until = new Date(bucket.until).toLocaleDateString();
    lines.push(key === "clients"
      ? `${label}: until ${until}`
      : `${label}: ${bucket.credits} credits until ${until}`);
  }
  $("balanceText").textContent = lines.join("\n");
  $("settingsPlan").textContent = lines.join("\n");
}

async function loadProfile() {
  if (!supabaseClient || !currentUser) return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .single();

  if (error) console.error("Profile error:", error);
  else currentProfile = data;
  updateAccountDisplay();
}

async function loadBusiness() {
  if (!supabaseClient || !currentUser) return;
  const { data, error } = await supabaseClient.from("business_profiles").select("*").limit(1);
  if (error) console.error("Business profile error:", error);
  else currentBusiness = data[0] || null;
}

const BUSINESS_FIELDS = {
  name: "bizName", about: "bizAbout", services: "bizServices",
  prices: "bizPrices", contact: "bizContact"
};

function fillBusinessForm() {
  showMessage($("bizMessage"), "");
  for (const [column, id] of Object.entries(BUSINESS_FIELDS)) {
    $(id).value = currentBusiness?.[column] || "";
  }
}

$("businessForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!requireLogin("Log in to save your profile.", "business")) return;

  const row = { user_id: currentUser.id };
  for (const [column, id] of Object.entries(BUSINESS_FIELDS)) row[column] = $(id).value.trim();

  const { error } = await supabaseClient.from("business_profiles").upsert(row);
  if (error) {
    console.error("Business save error:", error);
    showMessage($("bizMessage"), "Could not save your profile. Try again.");
    return;
  }
  currentBusiness = row;
  showMessage($("bizMessage"), "Profile saved.", "success");
});

function clearUserData() {
  currentUser = null;
  currentProfile = null;
  currentBusiness = null;
  lastResult = null;
  clientCache = [];
  historyCache = [];
  stopEditing();
  $("clientList").innerHTML = "";
  $("clientCount").textContent = "0 clients";
  $("clientSearch").value = "";
  $("historyList").innerHTML = "";
  $("resultText").textContent = "";
  resultRaw = "";
  reminderCache = [];
  dashWeek = [];
  dashClients = null;
  linksCache = [];
  editingLink = null;
  editingId = null;
  pushReminders();
  $("resultSources").innerHTML = "";
  $("resultArea").classList.add("hidden");
  $("userPrompt").value = "";
  $("characterCount").textContent = "0";
  $("buyMessage").textContent = "";
  $("deleteConfirm").value = "";
  $("changePassword").value = "";
  fillBusinessForm();
  saveDraft();
  updateAccountDisplay();
}

async function signedIn(user) {
  currentUser = user;
  updateAccountDisplay();
  if (window.AucMode) AucMode.sync(user);
  await Promise.all([loadProfile(), loadBusiness(), loadReminders(), loadLinks()]);
  if (activeTool === "home") loadDash();
  maybeWelcome(user);
}

// ---------- Welcome page for new accounts ----------
function welcomeCreditsHtml() {
  const bought = currentProfile?.credits_remaining ?? 0;
  const extra = [];
  for (const [key, label] of Object.entries(PLAN_NAMES)) {
    const bucket = proBucket(key);
    if (bucket) extra.push(key === "clients" ? `${label} is active` : `${label}: ${bucket.credits} credits`);
  }
  const mins = Math.max(0, Math.floor(bought));
  return `<div class="big">⚡ ${bought} credits</div>
    <p>These are yours to use on any tool, and they do not expire.${mins ? ` For Clips, that is enough for a video of up to ${mins} minute${mins === 1 ? "" : "s"}.` : ""}</p>
    ${extra.length ? `<p>${extra.join(" · ")}</p>` : ""}`;
}
function showWelcome() {
  $("welcomeCredits").innerHTML = welcomeCreditsHtml();
  $("welcomeGate").classList.remove("hidden");
  $("welcomeGate").scrollTop = 0;
}
function closeWelcome() {
  $("welcomeGate").classList.add("hidden");
  try { localStorage.setItem("auc_welcomed_" + (currentUser ? currentUser.id : ""), "1"); } catch (e) {}
  if (currentUser && supabaseClient) supabaseClient.auth.updateUser({ data: { auc_welcomed: true } }).catch(() => {});
}
function maybeWelcome(user) {
  try {
    if (!user || !currentProfile) return;
    if (user.user_metadata?.auc_welcomed) return;
    if (localStorage.getItem("auc_welcomed_" + user.id)) return;
    const isNew = Date.now() - new Date(user.created_at).getTime() < 7 * 86400000; // older accounts find it in the menu
    if (isNew) showWelcome();
  } catch (e) {}
}
$("welcomeStart").addEventListener("click", closeWelcome);
$("welcomeBtn").addEventListener("click", () => { closeOverlay("menuOverlay"); if (!currentUser) return requireLogin("Log in to see your credits."); showWelcome(); });

// ---------- Keeping web and app in step ----------
let refreshing = false;

// Picks up changes made elsewhere, and payments that have not been confirmed yet
async function refreshAccount() {
  if (refreshing || !currentUser || document.visibilityState !== "visible") return;
  refreshing = true;

  try {
    const recent = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data: pending } = await supabaseClient.from("payments")
      .select("tx_ref").eq("status", "pending").gt("created_at", recent).limit(1);

    if (pending?.length) {
      const { added } = await callPayments({ action: "check" });
      if (added) toast("Payment confirmed. Your purchase has been added.");
    }

    await loadProfile();
    if (!$("balances").classList.contains("hidden")) drawBalances();
  } catch (error) {
    console.error("Refresh error:", error);
  } finally {
    refreshing = false;
  }
}

setInterval(refreshAccount, 15000);
document.addEventListener("visibilitychange", refreshAccount);
window.addEventListener("focus", refreshAccount);

// ---------- Payments (Flutterwave) ----------
let returnedFromPayment =
  new URLSearchParams(window.location.search).has("tx_ref");

async function callPayments(body) {
  const { data, error } = await supabaseClient.functions.invoke("bright-worker", { body });
  if (error) {
    const details = await error.context?.json?.().catch(() => null);
    throw new Error(details?.error || "Payments are unavailable. Try again.");
  }
  return data;
}

async function checkPayment() {
  if (!requireLogin("Log in to check your payment.", "plans")) return;
  showMessage($("buyMessage"), "Checking your payment...", "success");

  try {
    // Flutterwave can take a few seconds to confirm, so ask more than once
    let added = 0;
    for (let attempt = 0; attempt < 5 && !added; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 4000));
      ({ added } = await callPayments({ action: "check" }));
    }
    await loadProfile();
    showMessage(
      $("buyMessage"),
      added
        ? "Payment confirmed. Your purchase has been added."
        : "No completed payment found yet. If you were charged, check again in a few minutes.",
      added ? "success" : "error"
    );
  } catch (error) {
    showMessage($("buyMessage"), error.message);
  }
}

$("checkPaymentBtn").addEventListener("click", checkPayment);

async function buy(button, order) {
  if (!requireLogin("Log in or create an account to buy.", "plans")) return;
  button.disabled = true;
  showMessage($("buyMessage"), "Opening the payment page...", "success");
  $("buyMessage").scrollIntoView({ block: "center" });

  try {
    const paid = currency;
    const result = await callPayments({ action: "checkout", currency: paid, ...order });
    // Never send someone to pay in a different currency from the one shown
    if ((result.currency || "NGN") !== paid) throw new Error("Dollar payments are not ready yet.");
    window.location.href = result.link;
  } catch (error) {
    showMessage($("buyMessage"), error.message);
  } finally {
    button.disabled = false;
  }
}

document.querySelectorAll(".buy-option").forEach(button => {
  button.addEventListener("click", () => buy(button, { product: button.dataset.product }));
});

// Prices shown here. The server has its own copy and decides what is charged.
const PRICES = {
  NGN: { sign: "₦", pack100: 4200, pack500: 18900, pack1000: 33600, social: 4500, bio: 4500, proposal: 4500, clients: 3000, clips: 7000, all: 14500, credit: 42, min: 20 },
  USD: { sign: "$", pack100: 3, pack500: 13.5, pack1000: 24, social: 3.2, bio: 3.2, proposal: 3.2, clients: 2.15, clips: 5, all: 10.35, credit: 0.03, min: 50 }
};

// Prices set in the admin area. The built-in numbers above stay as the fallback.
async function loadPrices() {
  try {
    const { data } = await supabaseClient.from("prices").select("key, ngn, usd");
    for (const row of data || []) {
      const ngn = Number(row.ngn), usd = Number(row.usd);
      if (!(ngn > 0) || !(usd > 0)) continue;
      if (row.key === "credit") { PRICES.NGN.credit = ngn; PRICES.USD.credit = usd; }
      else if (row.key in PRICES.NGN && row.key !== "sign" && row.key !== "min") {
        PRICES.NGN[row.key] = ngn; PRICES.USD[row.key] = usd;
      }
    }
    drawPrices();
  } catch {}
}

function savedCurrency() {
  try {
    const saved = localStorage.getItem("auc_currency");
    if (PRICES[saved]) return saved;
  } catch {}
  return Intl.DateTimeFormat().resolvedOptions().timeZone === "Africa/Lagos" ? "NGN" : "USD";
}

let currency = savedCurrency();

const money = amount => PRICES[currency].sign + amount.toLocaleString("en-US",
  Number.isInteger(amount) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Custom amount
const customCredits = () => {
  const credits = Number($("customCredits").value);
  return Number.isInteger(credits) && credits >= PRICES[currency].min && credits <= 5000
    ? credits
    : 0;
};

function drawCustomButton() {
  const credits = customCredits();
  const total = Math.round(credits * PRICES[currency].credit * 100) / 100;
  $("customBuy").textContent = credits ? `Buy ${credits} credits · ${money(total)}` : "Buy";
}

function drawPrices() {
  document.querySelector(`[name="currency"][value="${currency}"]`).checked = true;
  document.querySelectorAll("[data-price]").forEach(element => {
    element.textContent = money(PRICES[currency][element.dataset.price]);
  });
  $("creditRate").textContent = money(PRICES[currency].credit);
  $("customMin").textContent = PRICES[currency].min;
  $("customCredits").min = PRICES[currency].min;
  drawCustomButton();
}

document.querySelectorAll('[name="currency"]').forEach(radio => {
  radio.addEventListener("change", () => {
    currency = radio.value;
    try { localStorage.setItem("auc_currency", currency); } catch {}
    drawPrices();
  });
});

$("customCredits").addEventListener("input", drawCustomButton);

$("customForm").addEventListener("submit", event => {
  event.preventDefault();
  const credits = customCredits();
  if (!credits) {
    showMessage($("buyMessage"), `Enter a whole number from ${PRICES[currency].min} to 5,000.`);
    $("buyMessage").scrollIntoView({ block: "center" });
    return;
  }
  buy($("customBuy"), { product: "custom", credits });
});

drawPrices();

// ---------- Floating button (Android app only) ----------
if (window.AndroidFiles?.toggleBubble) {
  $("bubbleBtn").classList.remove("hidden");
  $("bubbleBtn").addEventListener("click", () => {
    $("menuOverlay").classList.add("hidden");
    window.AndroidFiles.toggleBubble();
  });
}

function handlePaymentReturn() {
  if (!returnedFromPayment || !currentUser) return;
  returnedFromPayment = false;
  window.history.replaceState({ view: "plans" }, "", window.location.pathname);
  showView("plans");
  checkPayment();
}

// Password reset
let recovering = window.location.hash.includes("type=recovery");

function showNewPasswordForm() {
  recovering = true;
  showView("auth");
  document.querySelector("#authView .back-btn").classList.add("hidden");
  authForm.classList.add("hidden");
  $("forgotBtn").classList.add("hidden");
  document.querySelector(".auth-tabs").classList.add("hidden");
  $("newPasswordForm").classList.remove("hidden");
  $("authTitle").textContent = "Choose a new password";
  $("authDescription").textContent = "Enter it below, then continue.";
}

if (supabaseClient) {
  supabaseClient.auth.onAuthStateChange(event => {
    if (event === "PASSWORD_RECOVERY") showNewPasswordForm();
  });
}

$("forgotBtn").addEventListener("click", async () => {
  if (!supabaseClient) return;

  const email = $("email").value.trim();
  if (!email) {
    showMessage(authMessage, "Type your email above, then tap Forgot password.");
    return;
  }

  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });

  showMessage(
    authMessage,
    error ? error.message : "If that email has an account, a reset link is on its way.",
    error ? "error" : "success"
  );
});

$("newPasswordForm").addEventListener("submit", async event => {
  event.preventDefault();

  const { error } = await supabaseClient.auth.updateUser({
    password: $("newPassword").value
  });

  if (error) {
    showMessage(authMessage, error.message);
    return;
  }

  // Reload cleanly, already signed in
  window.location.replace(window.location.pathname);
});

// ---------- Tools ----------
function fillContentOptions(options) {
  const select = $("contentType");
  select.innerHTML = "";

  options.forEach(option => {
    const item = document.createElement("option");
    item.value = option;
    item.textContent = option;
    select.appendChild(item);
  });

  updateCustomTitleVisibility();
}

function updateCustomTitleVisibility() {
  const isCustom = $("contentType").value === "Custom title";
  $("customTitleWrap").classList.toggle("hidden", !isCustom);

  if (!isCustom) {
    $("customTitle").value = "";
  }
}

function updatePlatformOptions() {
  const platform = $("platformSelect").value;
  fillContentOptions(platformTypes[platform] || platformTypes.LinkedIn);

  $("toolDescription").textContent =
    `Create ${platform} content using AI, adapted to the platform's style.`;
}

function selectTool(tool) {
  if (!["home", "social", "bio", "proposal", "clients", "clips"].includes(tool)) return;

  activeTool = tool;

  document.querySelectorAll(".tool-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.tool === tool);
  });

  const isClients = tool === "clients";
  const isHome = tool === "home";
  const isClips = tool === "clips";

  $("dashPanel").classList.toggle("hidden", !isHome);
  $("generatorPanel").classList.toggle("hidden", isClients || isHome || isClips);
  $("clientPanel").classList.toggle("hidden", !isClients);
  $("clipsPanel").classList.toggle("hidden", !isClips);

  if (isClips) {
    if (window.Clips) Clips.mount();
    updateAccountDisplay();
    return;
  }

  if (isHome) {
    updateAccountDisplay();
    drawDashboard();
    loadDash();
    return;
  }

  if (isClients) {
    updateAccountDisplay();
    renderClients();
    return;
  }

  const config = toolConfigs[tool];

  $("toolEyebrow").textContent = config.eyebrow;
  $("toolTitle").textContent = config.title;
  $("toolDescription").textContent = config.description;
  $("inputLabel").textContent = config.label;
  $("userPrompt").placeholder = config.placeholder;

  $("platformWrap").classList.toggle("hidden", tool !== "social");

  if (tool === "social") {
    updatePlatformOptions();
  } else {
    fillContentOptions(config.options);
  }

  $("userPrompt").value = "";
  $("characterCount").textContent = "0";
  $("customTitle").value = "";
  $("resultArea").classList.add("hidden");
  showMessage($("generatorMessage"), "");
  setDefaultLength();
  updateAccountDisplay();
  saveDraft();
}

document.querySelectorAll(".tool-tab").forEach(button => {
  button.addEventListener("click", () => {
    selectTool(button.dataset.tool);
    window.scrollTo(0, 0);
  });
});

// Answer length and cost
const pref = () => {
  try { return localStorage.getItem("auc_length") || "auto"; } catch { return "auto"; }
};
const answerLength = () => document.querySelector('[name="answerLength"]:checked').value;

function setLength(value) {
  document.querySelector(`[name="answerLength"][value="${value}"]`).checked = true;
  updateCost();
}

function setDefaultLength() {
  const choice = pref();
  setLength(choice === "auto" ? (activeTool === "proposal" ? "long" : "short") : choice);
}

const costOf = (length, research) => 1 + (length === "long" ? 1 : 0) + (research ? 1 : 0);
const creditWord = cost => `${cost} credit${cost === 1 ? "" : "s"}`;

function updateCost() {
  $("generateBtn").textContent =
    "Generate with AI · " + creditWord(costOf(answerLength(), $("researchToggle").checked));
}

document.querySelectorAll('[name="answerLength"]').forEach(radio => {
  radio.addEventListener("change", updateCost);
});
$("researchToggle").addEventListener("change", updateCost);
$("defaultLength").value = pref();
$("defaultLength").addEventListener("change", () => {
  try { localStorage.setItem("auc_length", $("defaultLength").value); } catch {}
  setDefaultLength();
  showMessage($("settingsMessage"), "Saved.", "success");
});

// What was typed survives leaving the page, for example to confirm an email
function saveDraft() {
  try {
    const text = $("userPrompt").value;
    if (text) localStorage.setItem("auc_draft", JSON.stringify({ tool: activeTool, text }));
    else localStorage.removeItem("auc_draft");
  } catch {}
}

function restoreDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem("auc_draft"));
    if (!draft?.text || !toolConfigs[draft.tool]) return;
    selectTool(draft.tool);
    $("userPrompt").value = draft.text;
    $("characterCount").textContent = draft.text.length;
    saveDraft();
  } catch {}
}

$("platformSelect").addEventListener("change", updatePlatformOptions);
$("contentType").addEventListener("change", updateCustomTitleVisibility);
$("userPrompt").addEventListener("input", () => {
  $("characterCount").textContent = $("userPrompt").value.length;
  saveDraft();
});

$("clientCategory").addEventListener("change", () => {
  const custom = $("clientCategory").value === "Custom title";
  $("clientCustomTitleWrap").classList.toggle("hidden", !custom);

  if (!custom) {
    $("clientCustomTitle").value = "";
  }
});

// Authentication
authForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (!supabaseClient) {
    showMessage(authMessage, "Connection is unavailable. Check your internet and refresh.");
    return;
  }

  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    showMessage(authMessage, "Enter your email and password.");
    return;
  }

  if (password.length < 6) {
    showMessage(authMessage, "Password must be at least 6 characters.");
    return;
  }

  authSubmit.disabled = true;
  authSubmit.textContent = "Please wait...";
  showMessage(authMessage, "");

  try {
    let result;

    if (authMode === "signup") {
      result = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin + window.location.pathname
        }
      });
    } else {
      result = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });
    }

    if (result.error) throw result.error;

    if (authMode === "signup" && !result.data.session) {
      showMessage(
        authMessage,
        "Check your email to confirm your account. No email? You may already have an account: log in, or tap Forgot password.",
        "success"
      );
      return;
    }

    $("password").value = "";
    await signedIn(result.data.user);
    const returnTo = pendingLogin?.returnTo || "home";
    pendingLogin = null;
    history.replaceState({ view: returnTo }, "");
    showView(returnTo);
    if (returnTo === "home" && $("userPrompt").value) {
      showMessage($("generatorMessage"), "You're in. Tap Generate to continue.", "success");
    }
    handlePaymentReturn();

  } catch (error) {
    console.error("Authentication error:", error);
    showMessage(authMessage, error.message || "Authentication failed.");
  } finally {
    authSubmit.disabled = false;
    authSubmit.textContent = authMode === "signup"
      ? "Create account"
      : "Log in";
  }
});

$("logoutBtn").addEventListener("click", async () => {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    console.error(error);
    return;
  }

  clearUserData();
  history.replaceState({ view: "home" }, "");
  showView("home");
});

// ---------- Settings ----------
$("passwordForm").addEventListener("submit", async event => {
  event.preventDefault();
  const { error } = await supabaseClient.auth.updateUser({ password: $("changePassword").value });
  showMessage(
    $("settingsMessage"),
    error ? error.message : "Password changed.",
    error ? "error" : "success"
  );
  if (!error) $("changePassword").value = "";
});

$("deleteAccountBtn").addEventListener("click", async () => {
  if ($("deleteConfirm").value.trim() !== "DELETE") {
    showMessage($("settingsMessage"), "Type DELETE in capital letters first.");
    return;
  }
  if (!confirm("Delete your account for good? This cannot be undone.")) return;

  const button = $("deleteAccountBtn");
  button.disabled = true;
  try {
    await callPayments({ action: "delete_account" });
    await supabaseClient.auth.signOut({ scope: "local" });
    clearUserData();
    history.replaceState({ view: "home" }, "");
    showView("home");
    toast("Your account has been deleted.");
  } catch (error) {
    showMessage($("settingsMessage"), error.message);
  } finally {
    button.disabled = false;
  }
});

// ---------- AI generation ----------
function showResult(text, sources) {
  renderResult(text);
  showSources(sources);
  $("resultArea").classList.remove("hidden");
  const job = lastResult.job;
  document.querySelectorAll(".refine-btn").forEach(button => {
    const length = button.dataset.refine === "shorter" ? "short" : job.length;
    const price = lastResult.free ? "free" : costOf(length, false);
    button.textContent = `${button.dataset.label} · ${price}`;
  });
}

document.querySelectorAll(".refine-btn").forEach(button => {
  button.dataset.label = button.textContent;
});

let generating = false;

// The server writes the prompt; this only says what the user chose.
// rootId is the first result when this is a change to it, and refine is { change, text }.
async function runGeneration(job, research, rootId = null, refine = null) {
  if (generating) return;
  generating = true;
  const buttons = [$("generateBtn"), ...document.querySelectorAll(".refine-btn")];
  buttons.forEach(button => button.disabled = true);
  $("generateBtn").textContent = "Generating...";
  showMessage($("generatorMessage"), "Creating your content...", "success");
  const user = currentUser.id;

  try {
    const { data, error } = await supabaseClient.functions.invoke("Generate-", {
      body: {
        job: {
          tool: job.tool,
          toolName: job.toolName,
          platform: job.platform,
          task: job.task,
          userText: job.userText.slice(0, 5000)
        },
        tool: job.tool,
        length: job.length,
        research,
        refine: refine || undefined,
        refineOf: rootId || undefined
      }
    });

    if (error) {
      // Show the function's own message instead of the generic "non-2xx" one
      const details = await error.context?.json?.().catch(() => null);
      throw new Error(details?.error || error.message);
    }
    if (!data || !data.success) throw new Error(data?.error || "Generation failed.");
    if (currentUser?.id !== user) return; // logged out meanwhile

    const title = `${job.toolName}: ${job.task}`;
    lastResult = {
      title, job, sources: data.sources || [],
      rootId: rootId || data.generationId || null,
      free: !rootId && Boolean(data.generationId)
    };
    showResult(data.output || "", lastResult.sources);
    showMessage($("generatorMessage"), "Your result is ready.", "success");
    $("resultArea").scrollIntoView({ behavior: "smooth" });
    saveResult(title, data.output || "", lastResult.sources);
    await loadProfile();
  } catch (error) {
    console.error("Generation error:", error);
    showMessage($("generatorMessage"), error.message || "Something went wrong.");
  } finally {
    generating = false;
    buttons.forEach(button => button.disabled = false);
    updateCost();
  }
}

$("generatorForm").addEventListener("submit", event => {
  event.preventDefault();

  const userText = $("userPrompt").value.trim();
  const selectedType = $("contentType").value;
  const customTitle = $("customTitle").value.trim();

  if (!userText) {
    showMessage($("generatorMessage"), "Please enter your instructions.");
    return;
  }

  if (selectedType === "Custom title" && !customTitle) {
    showMessage($("generatorMessage"), "Please enter your custom title.");
    $("customTitle").focus();
    return;
  }

  if (!requireLogin("Log in or create a free account to generate.")) return;

  const platform = activeTool === "social" ? $("platformSelect").value : "";
  const job = {
    tool: activeTool,
    toolName: platform ? `${platform} Social Media Studio` : toolConfigs[activeTool].title,
    platform,
    task: selectedType === "Custom title" ? customTitle : selectedType,
    userText,
    length: answerLength()
  };
  runGeneration(job, $("researchToggle").checked);
});

document.querySelectorAll(".refine-btn").forEach(button => {
  button.addEventListener("click", () => {
    if (!lastResult || !requireLogin("Log in to refine this result.")) return;
    const change = button.dataset.refine;
    const job = {
      ...lastResult.job,
      length: change === "shorter" ? "short" : lastResult.job.length
    };
    runGeneration(job, false, lastResult.rootId, { change, text: resultRaw.slice(0, 9000) });
  });
});

function showSources(sources) {
  const list = $("resultSources");
  list.innerHTML = "";

  sources.forEach(source => {
    const link = document.createElement("a");
    link.href = source.url;
    link.textContent = source.title;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const item = document.createElement("li");
    item.appendChild(link);
    list.appendChild(item);
  });
}

// ---------- Saved results (private to each account) ----------
async function saveResult(title, content, sources) {
  const { error } = await supabaseClient.from("saved_results").insert({
    title: title.slice(0, 200),
    content: content.slice(0, 30000),
    sources
  });

  if (error) {
    console.error("Save error:", error);
    showMessage($("generatorMessage"), "Result ready, but it could not be saved. Copy it now.");
    return;
  }
  loadDash(); // redraw "Your week" right away
}

// Clips: one short summary per finished search goes into History (and counts in "Your week")
window.saveClipsNote = async function (title, content) {
  if (!currentUser || !supabaseClient) return;
  const { error } = await supabaseClient.from("saved_results").insert({ title: title.slice(0, 200), content: content.slice(0, 30000), sources: [] });
  if (error) { console.error("Clips note error:", error); window.logWork(); return; }
  loadDash();
};

// Work that is not a saved result (Clips) is counted in "Your week" from this device
function workKey() { return "auc_work_" + (currentUser ? currentUser.id : ""); }
function localWork() {
  try {
    const cut = Date.now() - 7 * 86400000;
    return (JSON.parse(localStorage.getItem(workKey()) || "[]") || []).filter(t => t > cut);
  } catch (e) { return []; }
}
window.logWork = function () {
  if (!currentUser) return;
  try { localStorage.setItem(workKey(), JSON.stringify(localWork().concat(Date.now()).slice(-200))); } catch (e) {}
  drawDashboard();
};

// Rebuilds enough of the request to refine an old result
function jobFromTitle(title) {
  const [toolName, ...task] = title.split(": ");
  const tool = /Proposal/.test(toolName) ? "proposal" : /Bio/.test(toolName) ? "bio" : "social";
  return {
    tool, toolName, task: task.join(": "), platform: "", userText: title,
    length: tool === "proposal" ? "long" : "short"
  };
}

function openSaved(item) {
  const job = jobFromTitle(item.title);
  selectTool(job.tool);
  lastResult = { title: item.title, job, sources: item.sources || [] };
  go("home");
  showResult(item.content, lastResult.sources);
  $("resultArea").scrollIntoView();
}

async function loadHistory() {
  if (!supabaseClient || !currentUser) return;

  const { data, error } = await supabaseClient
    .from("saved_results")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);

  const list = $("historyList");
  list.innerHTML = "";
  historyCache = data || [];

  if (error || !data.length) {
    list.textContent = error ? "History is unavailable." : "No history yet.";
    return;
  }

  data.forEach(item => {
    const open = document.createElement("button");
    open.type = "button";
    open.className = "secondary-btn";
    open.textContent =
      `${new Date(item.created_at).toLocaleDateString()} · ${item.title}`;
    const isClips = /^Clips: /.test(item.title);
    open.addEventListener("click", () => {
      if (!isClips) return openSaved(item);
      const next = open.parentElement.nextElementSibling;
      if (next && next.classList.contains("history-note")) { next.remove(); return; }
      const note = document.createElement("p");
      note.className = "welcome-description history-note";
      note.style.whiteSpace = "pre-wrap";
      note.textContent = item.content;
      open.parentElement.after(note);
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-client";
    remove.textContent = "Delete";
    remove.addEventListener("click", async () => {
      if (!confirm("Delete this saved result?")) return;
      await supabaseClient.from("saved_results").delete().eq("id", item.id);
      loadHistory();
    });

    const row = document.createElement("div");
    row.className = "history-row";
    row.append(open, remove);
    list.appendChild(row);
  });
}

// ---------- Copy, share and export ----------
let toastTimer;
function toast(message) {
  if (!message) return;
  $("toast").textContent = message;
  $("toast").classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.add("hidden"), 4000);
}

let sheetJob = null;

// Asks "save or share?", then builds the file
function offerFile(title, extension, build) {
  sheetJob = { title, extension, build };
  $("sheetTitle").textContent = fileName(title, extension);
  openOverlay("sheet");
}

async function finishFile(share) {
  const job = sheetJob;
  $("sheet").classList.add("hidden");
  if (!job) return;
  try {
    if (inOldApp()) throw new Error("Install the latest AUCTIFEX app to save or share files.");
    toast("Preparing your file...");
    const blob = await job.build();
    $("toast").classList.add("hidden");
    toast(await deliver(fileName(job.title, job.extension), job.extension, blob, share));
  } catch (error) {
    console.error("File error:", error);
    toast(error.message || "Could not make the file.");
  }
}

$("sheetSave").addEventListener("click", () => finishFile(false));
$("sheetShare").addEventListener("click", () => finishFile(true));
$("sheetCancel").addEventListener("click", () => closeOverlay("sheet"));
$("sheet").addEventListener("click", event => {
  if (event.target === $("sheet")) closeOverlay("sheet");
});

$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(resultRaw);
    $("copyBtn").textContent = "Copied!";
    setTimeout(() => $("copyBtn").textContent = "Copy", 1500);
  } catch (error) {
    showMessage($("generatorMessage"), "Copy unavailable. Select the text manually.");
  }
});

$("shareTextBtn").addEventListener("click", async () => {
  try {
    toast(await shareText(resultRaw));
  } catch (error) {
    toast(error.message);
  }
});

$("pdfBtn").addEventListener("click", () => {
  const text = resultRaw;
  offerFile(lastResult?.title || "AUCTIFEX result", "pdf", () => makePdf(text));
});

$("wordBtn").addEventListener("click", () => {
  const text = resultRaw;
  offerFile(lastResult?.title || "AUCTIFEX result", "docx", () => makeWord(text));
});

$("historyExport").addEventListener("click", () => {
  if (!historyCache.length) return toast("There is no history to export yet.");
  const rows = [["Date", "Title", "Result"], ...historyCache.map(item =>
    [new Date(item.created_at).toLocaleDateString(), item.title, item.content])];
  offerFile("AUCTIFEX history", "xlsx", () => makeExcel("History", rows));
});

$("clientExport").addEventListener("click", () => {
  if (!requireLogin("Log in to export your clients.")) return;
  if (!clientCache.length) return toast("There are no clients to export yet.");
  const rows = [["Name", "Project", "Category", "Status", "Follow-up", "Notes", "Added"],
    ...clientCache.map(c => [c.name, c.service, c.category || "", c.status,
      c.follow_up || "", c.notes || "", new Date(c.created_at).toLocaleDateString()])];
  offerFile("AUCTIFEX clients", "xlsx", () => makeExcel("Clients", rows));
});

// Client Tracker: saved to the signed-in account
const OLD_CLIENT_KEY = "auctifex_global_clients";

// Offer to move clients saved on this phone by the earlier version
async function importOldClients() {
  let old = [];
  try {
    old = JSON.parse(localStorage.getItem(OLD_CLIENT_KEY) || "[]");
  } catch {
    return;
  }

  if (!old.length) return;
  if (!confirm(`Add the ${old.length} client(s) saved on this phone to this account?`)) return;

  const { error } = await supabaseClient.from("clients").insert(
    old.map(({ name, service, category, status, notes }) =>
      ({ name, service, category, status, notes }))
  );

  if (!error) localStorage.removeItem(OLD_CLIENT_KEY);
  else toast(clientError(error));
}

function clientError(error) {
  if (error.message?.includes("CLIENT_LIMIT")) {
    return "The free plan holds 5 clients. Get Client Tracker Pro in Plans & credits.";
  }
  if (error.message?.includes("FOLLOW_UP_PRO")) {
    return "Follow-up dates need Client Tracker Pro.";
  }
  return "Could not save the client. Try again.";
}

async function renderClients() {
  if (!supabaseClient || !currentUser) {
    $("clientList").innerHTML = '<div class="empty-clients">Log in to save and see your clients.</div>';
    return;
  }

  await importOldClients();

  const { data: clients, error } = await supabaseClient
    .from("clients")
    .select("*")
    .order("created_at", { ascending: false });

  showMessage($("clientMessage"), error ? "Your clients could not be loaded." : "");
  if (error) return;

  clientCache = clients;
  drawClients();
}

function drawClients() {
  const list = $("clientList");
  const total = clientCache.length;
  $("clientCount").textContent = hasClientPro()
    ? `${total} ${total === 1 ? "client" : "clients"}`
    : `${total} of 5 free clients`;

  const search = $("clientSearch").value.trim().toLowerCase();
  const shown = clientCache.filter(c =>
    [c.name, c.service, c.category, c.status, c.notes].join(" ").toLowerCase().includes(search));

  list.innerHTML = "";

  if (!shown.length) {
    const empty = document.createElement("div");
    empty.className = "empty-clients";
    empty.textContent = total
      ? "No client matches your search."
      : "No clients added yet. Add your first client above.";
    list.appendChild(empty);
    return;
  }

  const now = new Date();
  const today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  shown.forEach(client => {
    const card = document.createElement("article");
    card.className = "client-card";

    const add = (tag, text, className) => {
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      card.appendChild(element);
      return element;
    };

    add("h4", client.name);
    add("p", "Project: " + client.service);
    add("p", "Category: " + (client.category || "General"));
    add("span", client.status, "client-status");
    add("p", client.notes ? "Next step: " + client.notes : "No next step added.");
    if (client.follow_up) {
      const due = client.follow_up <= today && client.status !== "Completed";
      add("p", `${due ? "Follow up now" : "Follow up"}: ${client.follow_up}`, due ? "due" : "");
    }

    const actions = add("div", "", "chip-row");
    const action = (label, className, run) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.textContent = label;
      button.addEventListener("click", run);
      actions.appendChild(button);
    };

    action("Write proposal", "secondary-btn", () => writeProposal(client));
    action("Edit", "secondary-btn", () => startEditing(client));
    action("Remove", "delete-client", async () => {
      if (!confirm(`Remove ${client.name}?`)) return;
      const { error } = await supabaseClient.from("clients").delete().eq("id", client.id);
      if (error) {
        showMessage($("clientMessage"), "Could not remove the client.");
        return;
      }
      if (editingClient === client.id) stopEditing();
      renderClients();
    });

    list.appendChild(card);
  });
}

$("clientSearch").addEventListener("input", drawClients);

function writeProposal(client) {
  selectTool("proposal");
  $("userPrompt").value = [
    `Client: ${client.name}`,
    `Project: ${client.service}`,
    client.notes ? `Notes: ${client.notes}` : ""
  ].filter(Boolean).join("\n");
  $("characterCount").textContent = $("userPrompt").value.length;
  saveDraft();
  window.scrollTo(0, 0);
  showMessage($("generatorMessage"), "Add any details, then tap Generate.", "success");
}

function startEditing(client) {
  editingClient = client.id;
  $("clientName").value = client.name;
  $("clientService").value = client.service;
  const known = [...$("clientCategory").options].some(o => o.value === client.category);
  $("clientCategory").value = known ? client.category : "Custom title";
  $("clientCustomTitle").value = known ? "" : client.category || "";
  $("clientCustomTitleWrap").classList.toggle("hidden", known);
  $("clientStatus").value = client.status;
  $("clientNotes").value = client.notes || "";
  $("clientFollowUp").value = client.follow_up || "";
  $("clientSubmit").textContent = "Save changes";
  $("clientCancel").classList.remove("hidden");
  $("clientForm").scrollIntoView({ behavior: "smooth" });
}

function stopEditing() {
  editingClient = null;
  $("clientForm").reset();
  $("clientCustomTitleWrap").classList.add("hidden");
  $("clientSubmit").textContent = "Add client";
  $("clientCancel").classList.add("hidden");
}

$("clientCancel").addEventListener("click", stopEditing);

$("clientForm").addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("clientName").value.trim();
  const service = $("clientService").value.trim();
  const categoryChoice = $("clientCategory").value;
  const customCategory = $("clientCustomTitle").value.trim();

  if (!name || !service) return;

  if (categoryChoice === "Custom title" && !customCategory) {
    $("clientCustomTitle").focus();
    return;
  }

  if (!requireLogin("Log in or create a free account to save clients.")) return;

  const row = {
    name,
    service,
    category: categoryChoice === "Custom title" ? customCategory : categoryChoice,
    status: $("clientStatus").value,
    notes: $("clientNotes").value.trim()
  };
  // Without Pro, leave any date saved earlier as it is
  if (hasClientPro()) row.follow_up = $("clientFollowUp").value || null;

  $("clientSubmit").disabled = true;
  const table = supabaseClient.from("clients");
  const { error } = editingClient
    ? await table.update(row).eq("id", editingClient)
    : await table.insert(row);
  $("clientSubmit").disabled = false;

  if (error) {
    console.error("Client save error:", error);
    showMessage($("clientMessage"), clientError(error));
    return;
  }

  stopEditing();
  renderClients();
});

// ---------- Result sections ----------
const isHeading = line => {
  const text = line.trim();
  return text.length > 0 && text.length <= 70 && !/[.,;:!?]$/.test(text) &&
    !/^([-•*]|\d+[.)])\s/.test(text);
};

// Splits a result into headed sections, so each can be opened or closed.
// A heading may have its text directly underneath or after a blank line.
function splitSections(text) {
  const sections = [];
  const add = body => {
    const last = sections[sections.length - 1];
    last.body = last.body ? last.body + "\n\n" + body : body;
  };

  for (const block of text.trim().split(/\n\s*\n/)) {
    const lines = block.split("\n");
    if (lines.length > 1 && isHeading(lines[0])) {
      let title = lines[0].trim();
      let rest = lines.slice(1);
      if (/^post\s+\d+/i.test(title) && rest.length > 1 && isHeading(rest[0])) {
        title += " · " + rest[0].trim();
        rest = rest.slice(1);
      }
      sections.push({ title, body: rest.join("\n").trim() });
    } else if (lines.length === 1 && isHeading(lines[0])) {
      sections.push({ title: lines[0].trim(), body: "" });
    } else if (sections.length) {
      add(block.trim());
    } else {
      sections.push({ title: "", body: block.trim() });
    }
  }
  return sections;
}

function renderResult(text) {
  resultRaw = text;
  const box = $("resultText");
  box.innerHTML = "";
  const sections = splitSections(text);
  const headed = sections.filter(section => section.title && section.body).length;
  $("sectionTools").classList.toggle("hidden", headed < 2);

  if (headed < 2) {
    box.textContent = text;
    return;
  }

  let opened = false;
  sections.forEach(section => {
    // Text with no heading, or a heading with nothing under it (a title or a signature)
    if (!section.title || !section.body) {
      const line = document.createElement("p");
      line.textContent = section.title || section.body;
      if (!section.body) line.className = "result-title";
      box.appendChild(line);
      return;
    }

    const details = document.createElement("details");
    details.className = "result-section";
    details.open = !opened;
    opened = true;

    const summary = document.createElement("summary");
    const name = document.createElement("span");
    name.textContent = section.title;
    summary.appendChild(name);

    // X posts show their length against the 280 limit
    if (/^post\s+\d+/i.test(section.title)) {
      const count = document.createElement("small");
      count.textContent = `${section.body.length}/280`;
      if (section.body.length > 280) count.className = "over";
      summary.appendChild(count);
    }

    const body = document.createElement("div");
    body.className = "section-body";
    body.textContent = section.body;

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "secondary-btn section-copy";
    copy.textContent = "Copy this part";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(section.body);
        toast("Copied.");
      } catch {
        toast("Copy unavailable. Select the text manually.");
      }
    });

    details.append(summary, body, copy);
    box.appendChild(details);
  });
}

const setSections = open =>
  $("resultText").querySelectorAll("details").forEach(item => item.open = open);
$("expandAll").addEventListener("click", () => setSections(true));
$("collapseAll").addEventListener("click", () => setSections(false));

// ---------- Platforms, linked accounts and the Post screen ----------
const PLATFORMS = {
  x: {
    name: "X", home: "https://x.com/", page: h => `https://x.com/${h}`,
    compose: t => (t.length <= 280 ? `https://x.com/intent/post?text=${encodeURIComponent(t)}` : "https://x.com/compose/post"),
    hint: "Longer than 280 characters? X Premium is needed for that, or split it into a thread."
  },
  linkedin: {
    name: "LinkedIn", home: "https://www.linkedin.com/feed/", page: h => `https://www.linkedin.com/in/${h}/`,
    compose: t => (t.length <= 1500 ? `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(t)}` : "https://www.linkedin.com/feed/?shareActive=true"),
    hint: "If LinkedIn opens with an empty box, paste your text."
  },
  instagram: {
    name: "Instagram", home: "https://www.instagram.com/", page: h => `https://www.instagram.com/${h}/`,
    hint: "Instagram needs a picture or video. Add your media in the app, then paste this as the caption."
  },
  facebook: {
    name: "Facebook", home: "https://www.facebook.com/", page: h => `https://www.facebook.com/${h}`,
    hint: "Facebook does not fill in text for you, so paste it into a new post."
  },
  tiktok: {
    name: "TikTok", home: "https://www.tiktok.com/", page: h => `https://www.tiktok.com/@${h}`,
    hint: "TikTok needs a video. Add your video in the app, then paste this as the caption."
  },
  threads: {
    name: "Threads", home: "https://www.threads.net/", page: h => `https://www.threads.net/@${h}`,
    compose: t => (t.length <= 500 ? `https://www.threads.net/intent/post?text=${encodeURIComponent(t)}` : "https://www.threads.net/"),
    hint: "If Threads opens with an empty box, paste your text."
  }
};
const platformName = key => PLATFORMS[key]?.name || "";

// Turns "@name", "name" or a full page address into just the handle
function cleanHandle(platform, raw) {
  let value = String(raw || "").trim();
  if (!value) return "";
  const fromAddress = value.match(/^(?:https?:\/\/)?(?:www\.|m\.)?[a-z]+\.[a-z]+\/(?:in\/|company\/|@|pages\/)?([A-Za-z0-9._-]+)/i);
  if (fromAddress && /\//.test(value)) value = fromAddress[1];
  value = value.replace(/^@+/, "").replace(/\/+$/, "");
  return /^[A-Za-z0-9._-]{1,60}$/.test(value) ? value : null;
}

function openLink(url) {
  const anchor = document.createElement("a");
  anchor.href = url;
  if (/^https?:/i.test(url)) {
    anchor.target = "_blank";
    anchor.rel = "noopener";
  }
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const box = document.createElement("textarea");
      box.value = text;
      box.style.position = "fixed";
      box.style.opacity = "0";
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand("copy");
      box.remove();
      return ok;
    } catch { return false; }
  }
}

const handlesFor = platform => linksCache.filter(row => row.platform === platform).map(row => row.handle);

async function loadLinks() {
  if (!supabaseClient || !currentUser) return;
  try {
    const { data, error } = await supabaseClient.from("social_links").select("id, platform, handle");
    if (error) throw error;
    const order = Object.keys(PLATFORMS);
    linksCache = data.filter(row => PLATFORMS[row.platform])
      .sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform) || a.handle.localeCompare(b.handle));
    fillLinks();
  } catch (error) {
    console.error("Links error:", error);
  }
}

function resetLinkForm() {
  editingLink = null;
  $("linkHandle").value = "";
  $("linkSubmit").textContent = "Add account";
  $("linkCancel").classList.add("hidden");
}

function fillLinks() {
  const list = $("linksList");
  list.innerHTML = "";
  if (!linksCache.length) {
    const empty = document.createElement("p");
    empty.className = "welcome-description";
    empty.textContent = "No accounts added yet.";
    list.appendChild(empty);
    return;
  }
  linksCache.forEach(row => {
    const card = document.createElement("article");
    card.className = "client-card";
    const title = document.createElement("h4");
    title.textContent = `${platformName(row.platform)} · @${row.handle}`;
    const actions = document.createElement("div");
    actions.className = "chip-row";
    const button = (label, className, run) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = className;
      element.textContent = label;
      element.addEventListener("click", run);
      actions.appendChild(element);
    };
    button("Open page", "secondary-btn", () => openLink(PLATFORMS[row.platform].page(row.handle)));
    button("Change", "secondary-btn", () => {
      editingLink = row.id;
      $("linkPlatform").value = row.platform;
      $("linkHandle").value = "@" + row.handle;
      $("linkSubmit").textContent = "Save change";
      $("linkCancel").classList.remove("hidden");
      $("linkHandle").focus();
    });
    button("Remove", "delete-client", async () => {
      const { error } = await supabaseClient.from("social_links").delete().eq("id", row.id);
      if (error) return showMessage($("linksMessage"), "Could not remove it. Try again.");
      if (editingLink === row.id) resetLinkForm();
      showMessage($("linksMessage"), `${platformName(row.platform)} @${row.handle} removed.`, "success");
      loadLinks();
    });
    card.append(title, actions);
    list.appendChild(card);
  });
}

$("linkPlatform").addEventListener("change", () => {
  $("linkHandle").placeholder = $("linkPlatform").value === "linkedin" ? "linkedin.com/in/yourname"
    : $("linkPlatform").value === "facebook" ? "facebook.com/yourpage" : "@yourname";
});
$("linkCancel").addEventListener("click", resetLinkForm);

// Add an account, or save a change to one. A platform can hold several (up to 5).
$("linksForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!requireLogin("Log in to add your accounts.", "accounts")) return;
  if (!hasPostPro()) {
    showMessage($("linksMessage"), "Linked accounts come with Social Media Pro or All-tools Pro.");
    return;
  }
  const platform = $("linkPlatform").value;
  const handle = cleanHandle(platform, $("linkHandle").value);
  if (!handle) {
    showMessage($("linksMessage"), `That ${platformName(platform)} name looks wrong. Use just your name, like @yourname.`);
    return;
  }
  const changing = editingLink;
  const { error } = changing
    ? await supabaseClient.from("social_links").update({ platform, handle }).eq("id", changing)
    : await supabaseClient.from("social_links").insert({ platform, handle });
  if (error) {
    console.error("Links save error:", error);
    showMessage($("linksMessage"),
      error.message?.includes("LINK_PRO") ? "Linked accounts come with Social Media Pro or All-tools Pro."
      : error.message?.includes("LINK_LIMIT") ? "You can add up to 5 accounts on each platform."
      : error.code === "23505" || error.message?.includes("duplicate") ? `@${handle} is already on your ${platformName(platform)} list.`
      : "Could not save. Try again.");
    return;
  }
  resetLinkForm();
  showMessage($("linksMessage"), `${platformName(platform)} @${handle} ${changing ? "updated" : "added"}.`, "success");
  loadLinks();
});

$("goAccounts").addEventListener("click", () => go("accounts"));
$("accountsUpgrade").addEventListener("click", () => go("plans"));
$("settingsAccounts").addEventListener("click", () => go("accounts"));
$("settingsTheme").addEventListener("click", () => go("theme"));

// The Post screen: copy the text, then jump into the app
let postItem = null;
function showPost({ id = null, title = "", text = "", platform = "" }) {
  postItem = { id, text, platform };
  $("postTitle").textContent = platform ? `Post to ${platformName(platform)}` : "Post your text";
  $("postText").textContent = text || "(No text saved. Open the app and write your post.)";
  $("postHint").textContent = platform
    ? (PLATFORMS[platform].hint || "Your text is copied. Paste it into a new post.")
    : "Pick where to post. Your text is copied first, so just paste it if the box opens empty.";
  const wrap = $("postButtons");
  wrap.innerHTML = "";
  const add = (label, className, run) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", run);
    wrap.appendChild(button);
  };

  const openPlatform = async (key, handle) => {
    const info = PLATFORMS[key];
    const copied = text ? await copyText(text) : false;
    toast(copied ? "Copied. Paste it into your post." : "Copy failed. Select the text and copy it.");
    const url = info.compose && text ? info.compose(text) : handle ? info.page(handle) : info.home;
    openLink(url);
  };

  if (text) add("Copy text", "secondary-btn", async () => toast(await copyText(text) ? "Copied." : "Copy failed."));
  const keys = platform ? [platform] : Object.keys(PLATFORMS);
  keys.forEach(key => {
    const style = platform ? "primary-btn" : "secondary-btn";
    const handles = handlesFor(key);
    if (PLATFORMS[key].compose || !handles.length) {
      // The app's own post box is used, or there is no page to open
      add(`Copy and open ${platformName(key)}`, style, () => openPlatform(key, handles[0]));
    } else {
      // One button for each of your pages on this platform
      handles.forEach(handle => add(`Copy and open ${platformName(key)} (@${handle})`, style, () => openPlatform(key, handle)));
    }
  });
  $("postDone").classList.toggle("hidden", !id);
  openOverlay("postSheet");
}

$("postClose").addEventListener("click", () => closeOverlay("postSheet"));
$("postSheet").addEventListener("click", event => {
  if (event.target === $("postSheet")) closeOverlay("postSheet");
});
$("postDone").addEventListener("click", async () => {
  if (postItem?.id) await supabaseClient.from("reminders").update({ done: true }).eq("id", postItem.id);
  closeOverlay("postSheet");
  loadReminders();
});

$("postNowBtn").addEventListener("click", () => {
  if (!requireLogin("Log in to post.", "home")) return;
  if (!hasPostPro()) {
    toast("The Post button comes with Social Media Pro or All-tools Pro.");
    go("plans");
    return;
  }
  showPost({ text: resultRaw.slice(0, 3000) });
});

// When the time comes (or you tap the alert), the Post screen opens once
function openedPosts() {
  try { return new Set(JSON.parse(localStorage.getItem("auc_opened") || "[]")); }
  catch { return new Set(); }
}
function maybeOpenDue() {
  if (!currentUser || !hasPostPro() || document.visibilityState !== "visible") return;
  if (OVERLAYS.some(name => !$(name).classList.contains("hidden"))) return;
  const opened = openedPosts();
  const due = reminderCache.find(item => {
    const time = new Date(item.remind_at).getTime();
    return !item.done && !opened.has(item.id) && time <= Date.now() && Date.now() - time < 6 * 3600000;
  });
  if (!due) return;
  opened.add(due.id);
  try { localStorage.setItem("auc_opened", JSON.stringify([...opened].slice(-200))); } catch {}
  showPost({ id: due.id, title: due.title, text: due.note, platform: due.platform || "" });
}

// ---------- Scheduled posts ----------
const hasPostPro = () =>
  Boolean(currentProfile?.is_pro || proBucket("social") || proBucket("all"));

async function loadReminders() {
  if (!supabaseClient || !currentUser) return;
  try {
    const { data, error } = await supabaseClient.from("reminders")
      .select("*").eq("done", false).order("remind_at", { ascending: true }).limit(60);
    if (error) throw error;
    reminderCache = data;
    pushReminders();
    drawReminders();
    if (activeTool === "home") drawDashboard();
    maybeOpenDue();
  } catch (error) {
    // Never let reminders get in the way of logging in
    console.error("Reminders error:", error);
  }
}

// The Android app schedules the alerts itself, so they arrive with the app closed
function pushReminders() {
  if (!window.AndroidFiles?.setReminders) return;
  const upcoming = reminderCache
    .filter(item => !item.done && new Date(item.remind_at) > new Date())
    .map(item => ({
      id: item.id,
      title: item.title,
      text: ((item.platform ? platformName(item.platform) + ": " : "") + (item.note || "Time to post.")).slice(0, 200),
      when: new Date(item.remind_at).getTime()
    }));
  try { window.AndroidFiles.setReminders(JSON.stringify(upcoming)); } catch {}
}

function notifyStatusText() {
  if (window.AndroidFiles?.setReminders) {
    return "Alerts arrive even when the app is closed. If none arrive, allow notifications for AUCTIFEX in your phone's settings.";
  }
  if (inOldApp()) return "Install the latest AUCTIFEX app to get alerts when the app is closed.";
  if (!("Notification" in window)) return "This browser cannot show alerts, so reminders appear inside the app.";
  return Notification.permission === "granted"
    ? "Browser alerts are on. They only work while AUCTIFEX is open; the Android app can alert you when it is closed."
    : "Alerts only work while AUCTIFEX is open in the browser. The Android app can alert you when it is closed.";
}

function drawReminders() {
  $("notifyStatus").textContent = notifyStatusText();
  $("reminderLock").classList.toggle("hidden", hasPostPro());
  const list = $("reminderList");
  list.innerHTML = "";

  if (!reminderCache.length) {
    list.textContent = "Nothing scheduled yet.";
    return;
  }

  reminderCache.forEach(item => {
    const card = document.createElement("article");
    card.className = "client-card";
    const late = new Date(item.remind_at) <= new Date();

    const title = document.createElement("h4");
    title.textContent = (item.platform ? platformName(item.platform) + " · " : "") + item.title;
    const when = document.createElement("p");
    when.textContent = (late ? "Was due " : "") + new Date(item.remind_at).toLocaleString();
    if (late) when.className = "due";
    card.append(title, when);

    if (item.note) {
      const note = document.createElement("p");
      note.textContent = item.note.length > 140 ? item.note.slice(0, 140) + "…" : item.note;
      card.appendChild(note);
    }

    const actions = document.createElement("div");
    actions.className = "chip-row";
    const button = (label, className, run) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = className;
      element.textContent = label;
      element.addEventListener("click", run);
      actions.appendChild(element);
    };

    button("Post", "secondary-btn", () =>
      showPost({ id: item.id, title: item.title, text: item.note, platform: item.platform || "" }));
    button("Edit", "secondary-btn", () => {
      editingId = item.id;
      $("reminderTitle").value = item.title;
      $("reminderNote").value = item.note || "";
      $("reminderPlatform").value = item.platform || "";
      const local = new Date(new Date(item.remind_at).getTime() - new Date().getTimezoneOffset() * 60000);
      $("reminderWhen").value = local.toISOString().slice(0, 16);
      $("reminderSubmit").textContent = "Save changes";
      $("reminderCancel").classList.remove("hidden");
      $("reminderTitle").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    button("Done", "secondary-btn", async () => {
      await supabaseClient.from("reminders").update({ done: true }).eq("id", item.id);
      loadReminders();
    });
    button("Delete", "delete-client", async () => {
      await supabaseClient.from("reminders").delete().eq("id", item.id);
      loadReminders();
    });
    card.appendChild(actions);
    list.appendChild(card);
  });
}

function setReminderMinimum() {
  const soon = new Date(Date.now() - new Date().getTimezoneOffset() * 60000 + 60000);
  $("reminderWhen").min = soon.toISOString().slice(0, 16);
}

$("reminderForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!requireLogin("Log in to set reminders.", "reminders")) return;

  if (!hasPostPro()) {
    showMessage($("reminderMessage"), "Scheduled posts come with Social Media Pro or All-tools Pro.");
    return;
  }

  const when = new Date($("reminderWhen").value);
  if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 30000) {
    showMessage($("reminderMessage"), "Choose a time in the future.");
    return;
  }

  const row = {
    title: $("reminderTitle").value.trim(),
    note: $("reminderNote").value.trim(),
    remind_at: when.toISOString(),
    platform: $("reminderPlatform").value || null
  };
  const { error } = editingId
    ? await supabaseClient.from("reminders").update({ ...row, done: false }).eq("id", editingId)
    : await supabaseClient.from("reminders").insert(row);

  if (error) {
    console.error("Reminder error:", error);
    showMessage($("reminderMessage"),
      error.message?.includes("REMINDER_PRO") ? "Scheduled posts come with Social Media Pro or All-tools Pro."
      : error.message?.includes("REMINDER_LIMIT") ? "You can have up to 50 scheduled posts waiting. Delete one first."
      : "Could not save. Try again.");
    return;
  }

  resetReminderForm();
  showMessage($("reminderMessage"), editingId ? "Changes saved." : "Post scheduled.", "success");
  loadReminders();
});

function resetReminderForm() {
  editingId = null;
  $("reminderForm").reset();
  $("reminderSubmit").textContent = "Schedule it";
  $("reminderCancel").classList.add("hidden");
}
$("reminderCancel").addEventListener("click", resetReminderForm);

$("reminderUpgrade").addEventListener("click", () => go("plans"));

$("notifyBtn").addEventListener("click", async () => {
  if (window.AndroidFiles?.askNotifications) {
    window.AndroidFiles.askNotifications();
  } else if (inOldApp()) {
    showMessage($("reminderMessage"), "Install the latest AUCTIFEX app first.");
  } else if ("Notification" in window) {
    await Notification.requestPermission();
  } else {
    showMessage($("reminderMessage"), "This browser cannot show alerts.");
  }
  drawReminders();
});

$("remindBtn").addEventListener("click", () => {
  if (!requireLogin("Log in to set a reminder.", "reminders")) return;
  go("reminders");
  setReminderMinimum();
  resetReminderForm();
  $("reminderTitle").value = `Post: ${(lastResult?.title || "my result").slice(0, 150)}`;
  $("reminderNote").value = resultRaw.slice(0, 3000);
});

// In-app alert when a reminder comes due while AUCTIFEX is open
function seenReminders() {
  try { return new Set(JSON.parse(localStorage.getItem("auc_seen") || "[]")); }
  catch { return new Set(); }
}

function checkDueReminders() {
  if (!currentUser || !reminderCache.length) return;
  const seen = seenReminders();
  let changed = false;

  reminderCache.forEach(item => {
    const due = new Date(item.remind_at).getTime();
    if (item.done || seen.has(item.id) || due > Date.now()) return;
    seen.add(item.id);
    changed = true;
    if (Date.now() - due > 6 * 3600000) return; // too old to announce
    toast(`Reminder: ${item.title}`);
    if (!window.AndroidFiles && "Notification" in window && Notification.permission === "granted") {
      try { new Notification("AUCTIFEX reminder", { body: item.title }); } catch {}
    }
  });

  if (changed) {
    try { localStorage.setItem("auc_seen", JSON.stringify([...seen].slice(-200))); } catch {}
    drawReminders();
  }
}

setInterval(checkDueReminders, 30000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") loadReminders();
});

// ---------- Sharing the app ----------
const SITE_URL = "https://erelxjadei-ux.github.io/auctifex-global/";
const APK_URL = "https://github.com/erelxjadei-ux/auctifex-global/releases/download/app-latest/AUCTIFEX.apk";

function shareMessage(kind) {
  if (kind === "app") {
    return "I use AUCTIFEX to write social posts, bios and client proposals with AI. Get the Android app (open the file after it downloads): " + APK_URL;
  }
  return "I use AUCTIFEX to write social posts, bios and client proposals with AI. New accounts get 10 free credits. Try it: " + SITE_URL;
}

function openShare() {
  drawShare();
  openOverlay("shareSheet");
}

function drawShare() {
  const kind = document.querySelector('[name="shareKind"]:checked').value;
  const link = kind === "app" ? APK_URL : SITE_URL;
  const message = shareMessage(kind);
  $("shareText").textContent = message;
  const wrap = $("shareButtons");
  wrap.innerHTML = "";
  const add = (label, className, run) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", run);
    wrap.appendChild(button);
  };
  const e = encodeURIComponent;
  add("Share…", "primary-btn", async () => {
    try {
      const note = await shareText(message);
      if (note) toast(note);
    } catch (error) {
      toast(error.message || "Sharing failed.");
    }
  });
  add("Copy message", "secondary-btn", async () => toast(await copyText(message) ? "Copied." : "Copy failed."));
  add("WhatsApp", "secondary-btn", () => openLink(`https://wa.me/?text=${e(message)}`));
  add("Telegram", "secondary-btn", () => openLink(`https://t.me/share/url?url=${e(link)}&text=${e(message.replace(link, "").trim())}`));
  add("X", "secondary-btn", () => openLink(`https://x.com/intent/post?text=${e(message)}`));
  add("LinkedIn", "secondary-btn", () => openLink(`https://www.linkedin.com/sharing/share-offsite/?url=${e(link)}`));
  add("Facebook", "secondary-btn", () => openLink(`https://www.facebook.com/sharer/sharer.php?u=${e(link)}`));
  add("Email", "secondary-btn", () => openLink(`mailto:?subject=${e("Try AUCTIFEX")}&body=${e(message)}`));
}

document.querySelectorAll('[name="shareKind"]').forEach(radio => radio.addEventListener("change", drawShare));
$("shareMenuBtn").addEventListener("click", openShare);
$("settingsShare").addEventListener("click", openShare);
$("dashShare").addEventListener("click", openShare);
$("shareClose").addEventListener("click", () => closeOverlay("shareSheet"));
$("shareSheet").addEventListener("click", event => {
  if (event.target === $("shareSheet")) closeOverlay("shareSheet");
});

// ---------- Home dashboard ----------
const TIPS = [
  "Be specific. Say who the post is for and what you want them to do next.",
  "Tap Shorter or More formal on a result. The first rewrite of each result is free.",
  "Add your business details under Business profile so every result sounds like you.",
  "Schedule your posts for the times your followers are online, then post in one tap.",
  "Follow up with a client within 48 hours. The Client Tracker keeps the dates for you.",
  "Turn on web research for results that need fresh facts. It uses 1 extra credit.",
  "Save your handles under My accounts so Post opens your own page."
];
let dashWeek = [];
let dashClients = null;

async function loadDash() {
  if (!supabaseClient || !currentUser) return;
  try {
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const [week, clients] = await Promise.all([
      supabaseClient.from("saved_results").select("created_at").gte("created_at", since).limit(500),
      supabaseClient.from("clients").select("id").limit(1000)
    ]);
    if (week.error) console.error("Week chart error:", week.error);
    dashWeek = week.error ? [] : (week.data || []);
    dashClients = clients.error ? null : (clients.data || []).length;
    drawDashboard();
  } catch (error) {
    console.error("Dashboard error:", error);
  }
}

function drawTicks(id, filled, total = 20) {
  const box = $(id);
  box.innerHTML = "";
  for (let i = 0; i < total; i++) {
    const tick = document.createElement("span");
    if (i < filled) tick.className = "on";
    box.appendChild(tick);
  }
}

function drawDashboard() {
  if (!$("dashPanel")) return;
  const name = currentUser?.email ? currentUser.email.split("@")[0].replace(/[^A-Za-z]+/g, " ").trim().split(" ")[0] : "";
  const shownName = name ? name[0].toUpperCase() + name.slice(1).toLowerCase() : "";
  $("dashTitle").textContent = currentUser ? `Welcome back${shownName ? ", " + shownName : ""}` : "Welcome to AUCTIFEX";
  $("dashSub").textContent = currentUser
    ? "Here is a quick look at your work."
    : "Write, polish and track your work with AI. Log in to get 10 free credits.";

  // Credits
  if (currentUser && currentProfile) {
    const top = creditBalances().reduce((best, item) => item.credits > best.credits ? item : best);
    $("dashCredits").textContent = currentProfile.is_pro ? "PRO" : String(top.credits);
    $("dashCreditsSub").textContent = currentProfile.is_pro ? "Unlimited generation" : "credits · tap to view";
    drawTicks("dashTicks", currentProfile.is_pro ? 20 : Math.min(20, Math.round(top.credits / 50 * 20)));
  } else {
    $("dashCredits").textContent = "–";
    $("dashCreditsSub").textContent = currentUser ? "Loading…" : "Log in to see your credits";
    drawTicks("dashTicks", 0);
  }

  // This week and the chart
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - i);
    days.push({ start: day.getTime(), label: day.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 3), count: 0 });
  }
  dashWeek.concat(currentUser ? localWork().map(t => ({ created_at: new Date(t).toISOString() })) : []).forEach(item => {
    const time = new Date(item.created_at).getTime();
    const slot = days.slice().reverse().find(day => time >= day.start);
    if (slot) slot.count++;
  });
  const total = days.reduce((sum, day) => sum + day.count, 0);
  $("dashWeek").textContent = currentUser ? String(total) : "–";
  $("dashWeekSub").textContent = total === 1 ? "result created" : "results created";
  drawTicks("dashWeekTicks", Math.min(20, total * 2));
  $("dashChartTotal").textContent = currentUser
    ? (total ? `${total} ${total === 1 ? "result" : "results"} in the last 7 days` : "Nothing yet. Make a result or a clip to see your week.")
    : "Log in to see your week.";
  const peak = Math.max(1, ...days.map(day => day.count));
  const bars = $("dashBars");
  bars.innerHTML = "";
  days.forEach((day, index) => {
    const column = document.createElement("div");
    column.className = "bar-col";
    const bar = document.createElement("div");
    bar.className = "bar" + (index % 2 ? " alt" : "") + (day.count && day.count === peak ? " peak" : "");
    bar.style.setProperty("--h", String(Math.max(0.05, day.count / peak)));
    const count = document.createElement("span");
    count.className = "bar-count";
    count.textContent = day.count || "";
    const label = document.createElement("small");
    label.textContent = day.label;
    column.append(count, bar, label);
    bars.appendChild(column);
  });

  // Clients
  $("dashClients").textContent = currentUser && dashClients !== null ? String(dashClients) : "–";
  $("dashClientsSub").textContent = hasClientPro() ? "clients tracked" : "of 5 free clients";
  drawTicks("dashClientTicks", dashClients === null ? 0 : Math.min(20, hasClientPro() ? dashClients * 2 : Math.round(dashClients / 5 * 20)));

  // Scheduled posts
  const upcoming = reminderCache
    .filter(item => !item.done && new Date(item.remind_at).getTime() > Date.now() - 6 * 3600000)
    .sort((a, b) => new Date(a.remind_at) - new Date(b.remind_at));
  $("dashPosts").textContent = currentUser ? String(upcoming.length) : "–";
  $("dashPostsSub").textContent = hasPostPro() ? (upcoming.length === 1 ? "post waiting" : "posts waiting") : "Pro feature";
  drawTicks("dashPostTicks", Math.min(20, upcoming.length * 4));

  const row = $("dashUpNext");
  row.innerHTML = "";
  if (!upcoming.length) {
    const empty = document.createElement("p");
    empty.className = "up-empty";
    empty.textContent = hasPostPro()
      ? "Nothing scheduled. Tap Schedule under any result to plan a post."
      : "Schedule posts and get a reminder at the right time with Social Media Pro.";
    row.appendChild(empty);
  } else {
    upcoming.slice(0, 8).forEach(item => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "up-card";
      const time = document.createElement("span");
      time.className = "up-time";
      time.textContent = new Date(item.remind_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
      const title = document.createElement("strong");
      title.textContent = item.title;
      const where = document.createElement("small");
      where.textContent = platformName(item.platform) || "Reminder";
      card.append(time, title, where);
      card.addEventListener("click", () => go("reminders"));
      row.appendChild(card);
    });
  }

  $("dashTip").textContent = TIPS[Math.floor(Date.now() / 86400000) % TIPS.length];
}

document.querySelectorAll("[data-open]").forEach(card =>
  card.addEventListener("click", () => { selectTool(card.dataset.open); window.scrollTo(0, 0); }));
$("statCredits").addEventListener("click", () => $("headerBtn").click());
$("statClients").addEventListener("click", () => selectTool("clients"));
$("statPosts").addEventListener("click", () => go(currentUser ? "reminders" : "auth"));

// ---------- Settings ----------
const START_TOOLS = ["home", "social", "bio", "proposal", "clients", "clips"];
function startPref() {
  try {
    const saved = localStorage.getItem("auc_start");
    if (START_TOOLS.includes(saved)) return saved;
  } catch {}
  return "home";
}

function fillSettings() {
  const since = currentUser.created_at ? new Date(currentUser.created_at).toLocaleDateString() : "";
  $("accountEmail").textContent =
    [currentUser.email || "", since ? `Member since ${since}` : ""].filter(Boolean).join("\n");
  $("defaultLength").value = pref();
  $("startTool").value = startPref();
  $("defaultCurrency").value = currency;
  $("settingsNotify").textContent =
    `Scheduled posts and linked accounts are part of Social Media Pro and All-tools Pro. ${notifyStatusText()}`;
  const where = window.AndroidFiles ? "Android app" : inOldApp() ? "Android app (needs updating)" : "Web browser";
  $("appInfo").textContent = `Running in: ${where}\nVersion: ${APP_VERSION}`;
  $("settingsBubble").classList.toggle("hidden", !window.AndroidFiles?.toggleBubble);
  showMessage($("settingsMessage"), "");
}

$("startTool").addEventListener("change", () => {
  try { localStorage.setItem("auc_start", $("startTool").value); } catch {}
  showMessage($("settingsMessage"), "Saved.", "success");
});

$("defaultCurrency").addEventListener("change", () => {
  currency = $("defaultCurrency").value;
  try { localStorage.setItem("auc_currency", currency); } catch {}
  drawPrices();
  showMessage($("settingsMessage"), "Saved.", "success");
});

$("settingsPlans").addEventListener("click", () => go("plans"));
$("settingsReminders").addEventListener("click", () => go("reminders"));
$("settingsLogout").addEventListener("click", () => $("logoutBtn").click());
$("settingsBubble").addEventListener("click", () => window.AndroidFiles?.toggleBubble());
$("refreshApp").addEventListener("click", async () => {
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(registrations.map(item => item.unregister()));
    for (const key of await caches?.keys?.() || []) await caches.delete(key);
  } catch {}
  window.location.href = window.location.pathname + "?refresh=" + Date.now();
});

$("settingsHistoryExport").addEventListener("click", async () => {
  const { data, error } = await supabaseClient.from("saved_results")
    .select("*").order("created_at", { ascending: false }).limit(500);
  if (error) return toast("Could not load your history.");
  if (!data.length) return toast("There is no history to export yet.");
  const rows = [["Date", "Title", "Result"], ...data.map(item =>
    [new Date(item.created_at).toLocaleDateString(), item.title, item.content])];
  offerFile("AUCTIFEX history", "xlsx", () => makeExcel("History", rows));
});

$("settingsClientExport").addEventListener("click", async () => {
  const { data, error } = await supabaseClient.from("clients")
    .select("*").order("created_at", { ascending: false });
  if (error) return toast("Could not load your clients.");
  if (!data.length) return toast("There are no clients to export yet.");
  const rows = [["Name", "Project", "Category", "Status", "Follow-up", "Notes", "Added"],
    ...data.map(c => [c.name, c.service, c.category || "", c.status,
      c.follow_up || "", c.notes || "", new Date(c.created_at).toLocaleDateString()])];
  offerFile("AUCTIFEX clients", "xlsx", () => makeExcel("Clients", rows));
});

$("clearHistoryBtn").addEventListener("click", async () => {
  if (!confirm("Delete all your saved results? This cannot be undone.")) return;
  const { error } = await supabaseClient.from("saved_results").delete().gte("created_at", "1970-01-01");
  if (error) return showMessage($("settingsMessage"), "Could not delete your history. Try again.");
  historyCache = [];
  showMessage($("settingsMessage"), "Your history was deleted.", "success");
});

// ---------- Support ----------
function diagnostics() {
  const where = window.AndroidFiles ? "Android app" : inOldApp() ? "Android app (old version)" : "Browser";
  return [
    `Account: ${currentUser?.email || "not logged in"}`,
    `Where: ${where}`,
    `Version: ${APP_VERSION}`,
    `Time: ${new Date().toString()}`,
    `Device: ${navigator.userAgent.slice(0, 120)}`
  ].join("\n");
}

// Messages to and from the support team (the admin replies from the admin area)
async function loadSupportThread() {
  const signedIn = Boolean(currentUser);
  $("supportChat").classList.toggle("hidden", !signedIn);
  $("supportGuest").classList.toggle("hidden", signedIn);
  if (!signedIn) return;
  const { data, error } = await supabaseClient.from("support_messages")
    .select("sender, body, created_at").order("created_at", { ascending: true }).limit(100);
  if (error) return;
  const list = $("supportThread");
  list.replaceChildren();
  if (!data.length) {
    const none = document.createElement("p");
    none.className = "welcome-description";
    none.textContent = "No messages yet.";
    list.append(none);
  }
  for (const message of data) {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble " + (message.sender === "admin" ? "from-support" : "from-you");
    const who = document.createElement("strong");
    who.textContent = (message.sender === "admin" ? "AUCTIFEX support" : "You") + " · " +
      new Date(message.created_at).toLocaleString();
    const text = document.createElement("p");
    text.textContent = message.body;
    bubble.append(who, text);
    list.append(bubble);
  }
  list.scrollTop = list.scrollHeight;
}

$("supportForm").addEventListener("submit", async event => {
  event.preventDefault();
  const body = $("supportText").value.trim();
  if (!body) return;
  $("supportSend").disabled = true;
  const { error } = await supabaseClient.from("support_messages").insert({ body });
  $("supportSend").disabled = false;
  if (error) {
    showMessage($("supportMessage"), error.message?.includes("SUPPORT_LIMIT")
      ? "You have sent a lot of messages. Please wait a little before sending more."
      : "Could not send. Check your connection and try again.");
    return;
  }
  $("supportText").value = "";
  showMessage($("supportMessage"), "Sent. We will reply here.", "success");
  loadSupportThread();
});

function fillSupport() {
  loadSupportThread();
  const mail = (subject, intro) =>
    `mailto:erelxjadei@gmail.com?subject=${encodeURIComponent(subject)}&body=` +
    encodeURIComponent(`${intro}\n\n\n--- Details (please keep) ---\n${diagnostics()}`);
  $("supportMail").href = mail("AUCTIFEX support", "Tell us what you were doing and what you saw:");
  $("supportPayMail").href = mail("AUCTIFEX payment problem",
    "Date and time of payment:\nAmount:\nWhat you bought:\nWhat happened:");
}

$("copyDiagnostics").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(diagnostics());
    toast("Copied. Paste it into your message.");
  } catch {
    toast("Copy unavailable.");
  }
});

// ---------- Initialize ----------
async function initializeApp() {
  setAuthMode("login");
  selectTool(startPref());
  restoreDraft();
  if (!recovering) history.replaceState({ view: "home" }, "");

  if (!supabaseClient) {
    toast("No connection. Check your internet and refresh.");
    return;
  }

  try {
    const { data, error } = await supabaseClient.auth.getSession();

    if (error) throw error;

    if (recovering) {
      showNewPasswordForm();
    } else if (data.session) {
      await signedIn(data.session.user);
      if (activeTool === "clients") renderClients();
      handlePaymentReturn();
    } else if (returnedFromPayment) {
      requireLogin("Log in to see your purchase.", "plans");
    }

    supabaseClient.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT" && currentUser) {
        clearUserData();
        history.replaceState({ view: "home" }, "");
        showView("home");
      }
    });

  } catch (error) {
    console.error("Session error:", error);
    updateAccountDisplay();
  }
}

initializeApp();
if (supabaseClient) { loadPrices(); loadAnnouncement(); }

// A message from the admin, shown at the top until the person closes it
async function loadAnnouncement() {
  try {
    const { data } = await supabaseClient.from("announcements").select("id, message")
      .order("id", { ascending: false }).limit(1);
    const note = data?.[0];
    let seen = "";
    try { seen = localStorage.getItem("auc_ann") || ""; } catch {}
    $("announceBar").classList.toggle("hidden", !note || seen === String(note.id));
    if (note) {
      $("announceText").textContent = note.message;
      $("announceBar").dataset.id = note.id;
    }
  } catch {}
}
$("announceClose").addEventListener("click", () => {
  $("announceBar").classList.add("hidden");
  try { localStorage.setItem("auc_ann", $("announceBar").dataset.id || ""); } catch {}
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && supabaseClient) loadAnnouncement(); });

// Hidden door: tap the version line 7 times to open the admin sign-in (the server decides who gets in)
let doorTaps = 0, doorTimer;
$("appInfo").addEventListener("click", () => {
  doorTaps++;
  clearTimeout(doorTimer);
  doorTimer = setTimeout(() => { doorTaps = 0; }, 2500);
  if (doorTaps >= 7) {
    doorTaps = 0;
    window.location.href = "admin.html";
  }
});


// ---------- App feel: offline notice, install button, offline copy ----------
function showOffline() {
  $("offlineBar").classList.toggle("hidden", navigator.onLine);
}
window.addEventListener("online", () => { showOffline(); toast("Back online."); });
window.addEventListener("offline", showOffline);
showOffline();

// Fade the opening screen away once the page is ready
window.addEventListener("load", () => {
  setTimeout(() => {
    $("splash").classList.add("done");
    setTimeout(() => $("splash").remove(), 500);
  }, 350);
});

let installPrompt = null;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("installApp").classList.remove("hidden");
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  $("installApp").classList.add("hidden");
});
$("installApp").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installApp").classList.add("hidden");
});
// iPhone has no install button; show the manual steps instead
const onIphone = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
$("iosInstall").classList.toggle("hidden", !onIphone);

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
