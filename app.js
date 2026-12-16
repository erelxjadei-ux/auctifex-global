
const SUPABASE_URL = "https://cbveezxuiypsgfynifgb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_xWJ62kVBKhk8nCb2gxvVfw_1pDdj076";

let supabaseClient = null;
let currentUser = null;
let currentProfile = null;
let authMode = "login";
let activeTool = "social";

const $ = id => document.getElementById(id);

const authView = $("authView");
const workspaceView = $("workspaceView");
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
    ? "Create an account and receive 5 free credits."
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

// Payments (Flutterwave)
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
  showMessage($("buyMessage"), "Checking your payment...", "success");

  try {
    const { added } = await callPayments({ action: "check" });
    await loadProfile();
    showMessage(
      $("buyMessage"),
      added
        ? "Payment confirmed. Your credits have been added."
        : "No completed payment found yet. If you were charged, check again in a few minutes.",
      added ? "success" : "error"
    );
  } catch (error) {
    showMessage($("buyMessage"), error.message);
  }
}

$("buyBtn").addEventListener("click", () => $("buyPanel").classList.toggle("hidden"));
$("checkPaymentBtn").addEventListener("click", checkPayment);

document.querySelectorAll(".buy-option").forEach(button => {
  button.addEventListener("click", async () => {
    button.disabled = true;
    showMessage($("buyMessage"), "Opening the payment page...", "success");

    try {
      const { link } = await callPayments({
        action: "checkout",
        product: button.dataset.product
      });
      window.location.href = link;
    } catch (error) {
      showMessage($("buyMessage"), error.message);
    } finally {
      button.disabled = false;
    }
  });
});

// Password reset
let recovering = window.location.hash.includes("type=recovery");

function showNewPasswordForm() {
  recovering = true;
  showAuthentication();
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

function clearUserData() {
  $("clientList").innerHTML = "";
  $("clientCount").textContent = "0 clients";
  $("historyList").innerHTML = "";
  $("resultText").textContent = "";
  $("resultSources").innerHTML = "";
  $("resultArea").classList.add("hidden");
  $("userPrompt").value = "";
  $("clientForm").reset();
  $("buyPanel").classList.add("hidden");
  $("buyMessage").textContent = "";
}

function showWorkspace() {
  authView.classList.add("hidden");
  workspaceView.classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  $("menuBtn").classList.remove("hidden");
  loadHistory();
  if (returnedFromPayment) {
    returnedFromPayment = false;
    window.history.replaceState({}, "", window.location.pathname);
    checkPayment();
  }
}

function showAuthentication() {
  workspaceView.classList.add("hidden");
  authView.classList.remove("hidden");
  $("logoutBtn").classList.add("hidden");
  $("menuBtn").classList.add("hidden");
  $("menuOverlay").classList.add("hidden");
  clearUserData();
}

async function loadProfile() {
  if (!supabaseClient || !currentUser) return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .single();

  if (error) {
    console.error("Profile error:", error);
    showMessage(authMessage, "Your profile could not be loaded.");
    return;
  }

  currentProfile = data;
  updateAccountDisplay();
}

function updateAccountDisplay() {
  if (!currentProfile) return;

  $("creditsValue").textContent = currentProfile.credits_remaining ?? 0;
  const proActive = new Date(currentProfile.pro_until || 0) > new Date();
  $("planBadge").textContent =
    currentProfile.is_pro || proActive ? "PRO PLAN" : "FREE PLAN";

  $("creditsNote").textContent = currentProfile.is_pro
    ? "You have unlimited generation."
    : `${currentProfile.credits_remaining ?? 0} credits remaining.`;
}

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
  if (!["social", "bio", "proposal", "clients"].includes(tool)) return;

  activeTool = tool;

  document.querySelectorAll(".tool-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.tool === tool);
  });

  const isClients = tool === "clients";

  $("generatorPanel").classList.toggle("hidden", isClients);
  $("clientPanel").classList.toggle("hidden", !isClients);

  if (isClients) {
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
}

document.querySelectorAll(".tool-tab").forEach(button => {
  button.addEventListener("click", () => {
    selectTool(button.dataset.tool);
    window.scrollTo(0, 0);
  });
});

// Menu (History)
$("menuBtn").addEventListener("click", () => {
  $("menuOverlay").classList.remove("hidden");
  loadHistory();
});
$("menuClose").addEventListener("click", () => $("menuOverlay").classList.add("hidden"));
$("menuOverlay").addEventListener("click", event => {
  if (event.target === $("menuOverlay")) $("menuOverlay").classList.add("hidden");
});

$("platformSelect").addEventListener("change", updatePlatformOptions);
$("contentType").addEventListener("change", updateCustomTitleVisibility);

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

    currentUser = result.data.user;
    await loadProfile();
    showWorkspace();
    selectTool("social");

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

// Logout
$("logoutBtn").addEventListener("click", async () => {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    console.error(error);
    return;
  }

  currentUser = null;
  currentProfile = null;
  showAuthentication();
});

// Character counter
$("userPrompt").addEventListener("input", () => {
  $("characterCount").textContent = $("userPrompt").value.length;
});

// AI generation
$("generatorForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!supabaseClient || !currentUser) {
    showMessage($("generatorMessage"), "Please log in first.");
    return;
  }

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

  let toolName = toolConfigs[activeTool].title;
  let platform = "";

  if (activeTool === "social") {
    platform = $("platformSelect").value;
    toolName = `${platform} Social Media Studio`;
  }

  const finalTask = selectedType === "Custom title"
    ? customTitle
    : selectedType;

  const lengthRule = activeTool === "proposal"
    ? `Write a complete, detailed proposal of about 600 to 900 words with these sections: Introduction, Understanding the Client's Needs, Proposed Solution, Scope and Deliverables, Timeline (broken into stages), Investment and Payment Terms, Client Responsibilities, Why Work With Me, Next Steps. Explain how each part benefits the client. Do not just list the user's details back. For anything not supplied, such as payment terms, suggest it and mark it (suggested). Sign it as [Your name], never as AUCTIFEX GLOBAL.`
    : "Keep it short unless the task needs length or the user asks for it. An X post or reply must be under 280 characters.";

  const prompt = `
You are AUCTIFEX GLOBAL, a professional AI growth assistant.

TOOL: ${toolName}
TASK: ${finalTask}
${platform ? `SOCIAL MEDIA PLATFORM: ${platform}` : ""}

USER INSTRUCTIONS:
${userText}

INSTRUCTIONS:
- Produce a polished, useful and professional result.
- Adapt the tone, structure and format to the selected task.
- For social media, adapt the writing style to the selected platform.
- Give ONE result only. No alternative options, introduction, explanation or extra tips.
- ${lengthRule}
- Do not invent facts about the user, their experience or their business.
- Do not name players, venues, scores, dates, prices or statistics unless they appear in the user's instructions or in search results provided below.
- Use plain text with clear headings. No Markdown symbols such as **, ### or ---.
- Make the result ready for the user to review and edit.
`;

  const button = $("generateBtn");
  button.disabled = true;
  button.textContent = "Generating...";
  $("resultArea").classList.add("hidden");
  showMessage($("generatorMessage"), "Creating your content...", "success");

  try {
    const { data, error } = await supabaseClient.functions.invoke(
      "Generate-",
      {
        body: {
          prompt,
          research: $("researchToggle").checked,
          query: userText.slice(0, 400)
        }
      }
    );

    if (error) {
      // Show the function's own message instead of the generic "non-2xx" one
      const details = await error.context?.json?.().catch(() => null);
      throw new Error(details?.error || error.message);
    }

    if (!data || !data.success) {
      throw new Error(data?.error || "Generation failed.");
    }

    $("resultText").textContent = data.output || "";
    showSources(data.sources || []);
    $("resultArea").classList.remove("hidden");

    if (data.credits_remaining !== undefined && currentProfile) {
      currentProfile.credits_remaining = data.credits_remaining;
      updateAccountDisplay();
    } else {
      await loadProfile();
    }

    showMessage($("generatorMessage"), "Your result is ready.", "success");
    saveResult(`${toolName}: ${finalTask}`, data.output || "", data.sources || []);

  } catch (error) {
    console.error("Generation error:", error);
    showMessage($("generatorMessage"), error.message || "Something went wrong.");
  } finally {
    button.disabled = false;
    button.textContent = "Generate with AI";
  }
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

// Saved results (private to each account)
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

  loadHistory();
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
    open.addEventListener("click", () => {
      $("menuOverlay").classList.add("hidden");
      // The result box lives in the writing tools, not Client Tracker
      if (activeTool === "clients") selectTool("social");
      $("resultText").textContent = item.content;
      showSources(item.sources || []);
      $("resultArea").classList.remove("hidden");
      $("resultArea").scrollIntoView({ behavior: "smooth" });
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

// Copy result
$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("resultText").textContent);
    $("copyBtn").textContent = "Copied!";
    setTimeout(() => $("copyBtn").textContent = "Copy", 1500);
  } catch (error) {
    showMessage($("generatorMessage"), "Copy unavailable. Select the text manually.");
  }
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
}

async function renderClients() {
  if (!supabaseClient || !currentUser) return;

  await importOldClients();

  const { data: clients, error } = await supabaseClient
    .from("clients")
    .select("*")
    .order("created_at", { ascending: false });
  const list = $("clientList");

  showMessage($("clientMessage"), error ? "Your clients could not be loaded." : "");
  if (error) return;

  $("clientCount").textContent =
    `${clients.length} ${clients.length === 1 ? "client" : "clients"}`;

  list.innerHTML = "";

  if (clients.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-clients";
    empty.textContent = "No clients added yet. Add your first client above.";
    list.appendChild(empty);
    return;
  }

  clients.forEach(client => {
    const card = document.createElement("article");
    card.className = "client-card";

    const heading = document.createElement("h4");
    heading.textContent = client.name;

    const service = document.createElement("p");
    service.textContent = "Project: " + client.service;

    const category = document.createElement("p");
    category.textContent = "Category: " + (client.category || "General");

    const status = document.createElement("span");
    status.className = "client-status";
    status.textContent = client.status;

    const notes = document.createElement("p");
    notes.textContent = client.notes
      ? "Next step: " + client.notes
      : "No next step added.";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-client";
    remove.textContent = "Remove client";
    remove.addEventListener("click", async () => {
      if (!confirm(`Remove ${client.name}?`)) return;
      const { error } = await supabaseClient.from("clients").delete().eq("id", client.id);
      if (error) {
        showMessage($("clientMessage"), "Could not remove the client.");
        return;
      }
      renderClients();
    });

    card.append(heading, service, category, status, notes, remove);
    list.appendChild(card);
  });
}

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

  const category = categoryChoice === "Custom title"
    ? customCategory
    : categoryChoice;

  const { error } = await supabaseClient.from("clients").insert({
    name,
    service,
    category,
    status: $("clientStatus").value,
    notes: $("clientNotes").value.trim()
  });

  if (error) {
    console.error("Client save error:", error);
    showMessage($("clientMessage"), "Could not save the client. Try again.");
    return;
  }

  $("clientForm").reset();
  $("clientCustomTitleWrap").classList.add("hidden");
  renderClients();
});

// Initialize
async function initializeApp() {
  setAuthMode("login");
  selectTool("social");

  if (!supabaseClient) return;

  try {
    const { data, error } = await supabaseClient.auth.getSession();

    if (error) throw error;

    if (recovering) {
      showNewPasswordForm();
    } else if (data.session) {
      currentUser = data.session.user;
      await loadProfile();
      showWorkspace();
    } else {
      showAuthentication();
    }

    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        currentUser = null;
        currentProfile = null;
        showAuthentication();
      }
    });

  } catch (error) {
    console.error("Session error:", error);
    showAuthentication();
  }
}

initializeApp();
