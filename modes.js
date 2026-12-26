// AUCTIFEX modes (W.F 83): Creator, Freelancer or Both. Decides which tools are shown.
window.AucMode = (function () {
  var KEY = "auc_mode";
  var MODES = {
    creator: { label: "Creator", tools: ["home", "social", "clips"], hint: "Social posts and Clips." },
    freelancer: { label: "Freelancer", tools: ["home", "bio", "proposal", "clients"], hint: "Bio, Proposals and Clients." },
    both: { label: "Both", tools: ["home", "social", "bio", "proposal", "clips", "clients"], hint: "Everything." }
  };

  function saved() { try { var m = localStorage.getItem(KEY); return MODES[m] ? m : ""; } catch (e) { return ""; } }
  function current() { return saved() || "both"; }

  function toolOf(el) { return el.dataset.tool || el.dataset.open || (el.dataset.viewOpen === "clips" ? "clips" : ""); }

  function apply() {
    var allowed = MODES[current()].tools;
    var tabs = document.querySelectorAll(".tool-tab"), shown = 0;
    tabs.forEach(function (t) {
      var show = allowed.indexOf(toolOf(t)) !== -1;
      t.classList.toggle("hidden", !show);
      if (show) shown++;
    });
    var bar = document.querySelector(".tool-tabs");
    if (bar) bar.style.gridTemplateColumns = "repeat(" + Math.max(shown, 1) + ", minmax(0, 1fr))";
    document.querySelectorAll(".tool-card").forEach(function (c) {
      c.classList.toggle("hidden", allowed.indexOf(toolOf(c)) === -1);
    });
    // If the open tool was hidden by the new mode, go back to Home
    if (typeof activeTool !== "undefined" && allowed.indexOf(activeTool) === -1 && typeof selectTool === "function") selectTool("home");
    renderPickers();
  }

  function renderPickers() {
    var has = !!saved(), cur = current();
    document.querySelectorAll(".mode-picker").forEach(function (box) {
      box.innerHTML =
        '<p class="th-kicker">' + (has ? "Your mode" : "What do you do?") + "</p>" +
        '<div class="th-sizes">' + Object.keys(MODES).map(function (k) {
          return '<button type="button" class="th-size' + (has && k === cur ? " on" : "") + '" data-mode="' + k + '">' + MODES[k].label + "</button>";
        }).join("") + "</div>" +
        '<p class="welcome-description">' + (has ? MODES[cur].hint + " Change this any time." : "Pick one to show only the tools you need. Until then, you see everything.") + "</p>";
    });
  }

  function remember(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) {}
    if (typeof currentUser !== "undefined" && currentUser && typeof supabaseClient !== "undefined" && supabaseClient) {
      supabaseClient.auth.updateUser({ data: { auc_mode: mode } }).catch(function () {});
    }
  }

  function set(mode) {
    if (!MODES[mode]) return;
    remember(mode);
    apply();
  }

  // After login: the account's choice wins, so it follows the user to a new phone
  function sync(user) {
    var fromAccount = user && user.user_metadata && user.user_metadata.auc_mode;
    if (MODES[fromAccount]) { try { localStorage.setItem(KEY, fromAccount); } catch (e) {} apply(); }
    else if (saved()) remember(saved());
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-mode]");
    if (b && b.closest(".mode-picker")) set(b.dataset.mode);
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
  return { set: set, current: current, sync: sync, apply: apply };
})();
