// AUCTIFEX modes (W.F 84): Creator or Freelancer. Decides which tools are shown.
window.AucMode = (function () {
  var KEY = "auc_mode";
  var MODES = {
    creator: { label: "Creator", tools: ["home", "social", "clips"] },
    freelancer: { label: "Freelancer", tools: ["home", "bio", "proposal", "clients"] }
  };

  function saved() { try { var m = localStorage.getItem(KEY); return MODES[m] ? m : ""; } catch (e) { return ""; } }
  function toolOf(el) { return el.dataset.tool || el.dataset.open || ""; }

  function apply() {
    var mode = saved();
    var gate = document.getElementById("modeGate"), chip = document.getElementById("modeChip");
    if (gate) gate.classList.toggle("hidden", !!mode);
    if (!mode) { if (chip) chip.textContent = "Mode"; return; }
    var allowed = MODES[mode].tools, shown = 0;
    document.querySelectorAll(".tool-tab").forEach(function (t) {
      var show = allowed.indexOf(toolOf(t)) !== -1;
      t.classList.toggle("hidden", !show);
      if (show) shown++;
    });
    var bar = document.querySelector(".tool-tabs");
    if (bar) bar.style.gridTemplateColumns = "repeat(" + Math.max(shown, 1) + ", minmax(0, 1fr))";
    document.querySelectorAll(".tool-card").forEach(function (c) { c.classList.toggle("hidden", allowed.indexOf(toolOf(c)) === -1); });
    if (chip) chip.textContent = MODES[mode].label + " ⇄";
    // If the open tool is not part of this mode, go back to Home
    if (typeof activeTool !== "undefined" && allowed.indexOf(activeTool) === -1 && typeof selectTool === "function") selectTool("home");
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
    var t = e.target.closest && e.target.closest("[data-gate-mode], #modeChip");
    if (!t) return;
    if (t.id === "modeChip") {
      var next = saved() === "creator" ? "freelancer" : "creator";
      set(next);
      if (typeof toast === "function") toast("Switched to " + MODES[next].label + " mode");
      if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
    } else {
      set(t.dataset.gateMode);
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
  return { set: set, current: saved, sync: sync, apply: apply };
})();
