// AUCTIFEX Clips (W.F 79): paste a video link, get the best moments, make clips.
// Uses app.js helpers: $, supabaseClient, showMessage, copyText, toast, go.
window.Clips = (function () {
  var state = { url: "", moments: [], reel: null, mode: "reel", maxSeconds: 60, busy: false };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

  async function failText(error) {
    var ctx = error && error.context, d = null;
    try { d = ctx && ctx.json ? await ctx.clone().json() : null; } catch (e) { d = null; }
    if (d && d.error) return d.error;
    var status = ctx && ctx.status;
    if (status === 504 || status === 546 || status === 502) return "This took too long and the server stopped waiting (" + status + "). Please try again, or use a shorter video.";
    if (status) return "The server could not finish (" + status + "). Please try again.";
    return (error && error.message) || "Something went wrong.";
  }

  async function find() {
    if (state.busy) return;
    var msg = $("clipsMessage");
    var url = $("clipsUrl").value.trim();
    if (!/^https:\/\//i.test(url)) return showMessage(msg, "Paste a full link that starts with https://");
    if (!$("clipsOwns").checked) return showMessage(msg, "Please confirm you have the right to use this video.");
    state.busy = true; state.url = url;
    state.maxSeconds = +$("clipsLength").value;
    state.mode = document.querySelector('input[name="clipsMode"]:checked').value;
    state.reel = null; state.moments = [];
    $("clipsFind").disabled = true;
    $("clipsResults").innerHTML = "";
    showMessage(msg, "Listening to your video. This can take a few minutes, so please keep this page open...", "success");
    try {
      var res = await supabaseClient.functions.invoke("clever-action", {
        body: { url: url, owns: true, count: 3, maxSeconds: state.maxSeconds, mode: state.mode }
      });
      if (res.error) throw new Error(await failText(res.error));
      if (!res.data || !res.data.success) throw new Error((res.data && res.data.error) || "Could not look at this video.");
      state.moments = res.data.moments || [];
      state.reel = res.data.reel || null;
      var n = state.reel ? 1 : state.moments.length;
      showMessage(msg, (state.reel ? "Your highlights reel is ready to make" : "Found " + n + " clip" + (n === 1 ? "" : "s")) + " from your " + res.data.minutes + "-minute video. " + res.data.cost + " credit" + (res.data.cost === 1 ? "" : "s") + " used.", "success");
      render();
      if (typeof loadProfile === "function") loadProfile();
    } catch (e) {
      showMessage(msg, e.message);
    } finally {
      state.busy = false; $("clipsFind").disabled = false;
    }
  }

  function render() {
    if (state.reel) {
      var r = state.reel, t = r.title + "\n\n" + r.summary + "\n\n" + r.tags.map(function (x) { return "#" + x; }).join(" ");
      $("clipsResults").innerHTML = '<div class="clip-card" data-i="0">' +
        '<p class="th-kicker">Highlights reel · ' + r.parts.length + " parts · " + r.seconds + " sec</p>" +
        "<h3>" + esc(r.title) + "</h3><p>" + esc(r.summary) + "</p>" +
        '<p class="clip-tags">' + r.tags.map(function (x) { return "#" + esc(x); }).join(" ") + "</p>" +
        '<p class="welcome-description">Parts: ' + r.parts.map(function (p) { return mmss(p.start) + "–" + mmss(p.end); }).join(" · ") + "</p>" +
        '<label class="th-check"><input type="checkbox" class="clip-vertical"> Vertical (9:16) for TikTok, Reels and Shorts</label>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make highlights reel</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(t) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
      return;
    }
    $("clipsResults").innerHTML = state.moments.map(function (m, i) {
      var text = m.title + "\n\n" + m.summary + "\n\n" + m.tags.map(function (t) { return "#" + t; }).join(" ");
      return '<div class="clip-card" data-i="' + i + '">' +
        '<p class="th-kicker">Clip ' + (i + 1) + " · " + mmss(m.start) + " to " + mmss(m.end) + " (" + (m.end - m.start) + " sec)</p>" +
        "<h3>" + esc(m.title) + "</h3><p>" + esc(m.summary) + "</p>" +
        '<p class="clip-tags">' + m.tags.map(function (t) { return "#" + esc(t); }).join(" ") + "</p>" +
        '<label class="th-check"><input type="checkbox" class="clip-vertical"> Vertical (9:16) for TikTok, Reels and Shorts</label>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make clip</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(text) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
    }).join("");
  }

  async function make(card) {
    var m = state.reel ? { parts: state.reel.parts } : state.moments[+card.dataset.i], msg = card.querySelector(".clip-msg"), btn = card.querySelector(".clip-make");
    btn.disabled = true;
    showMessage(msg, "Making your clip...", "success");
    try {
      // Fetch directly: the helper turns video replies into text, which breaks the file
      var sess = await supabaseClient.auth.getSession();
      var token = sess.data && sess.data.session && sess.data.session.access_token;
      if (!token) throw new Error("Please log in again.");
      var r = await fetch(SUPABASE_URL + "/functions/v1/clever-action", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ action: "cut", url: state.url, owns: true, start: m.start, end: m.end, parts: m.parts, vertical: card.querySelector(".clip-vertical").checked })
      });
      if (!r.ok) {
        var d = await r.json().catch(function () { return null; });
        throw new Error((d && d.error) || "Could not make the clip (" + r.status + ").");
      }
      var res = { data: await r.blob() };
      var href = URL.createObjectURL(res.data);
      card.querySelector(".clip-out").innerHTML = '<video controls playsinline preload="auto" src="' + href + '#t=0.3"></video>' +
        '<a class="primary-btn th-btn" download="auctifex-clip-' + (+card.dataset.i + 1) + '.mp4" href="' + href + '">Download clip</a>';
      showMessage(msg, "Your clip is ready.", "success");
    } catch (e) {
      showMessage(msg, e.message);
    } finally { btn.disabled = false; }
  }

  function mount() {
    var box = $("clipsStudio");
    if (!box || box.dataset.ready) return;
    box.dataset.ready = "1";
    box.innerHTML =
      '<label for="clipsUrl">Video link</label>' +
      '<input id="clipsUrl" type="url" placeholder="https://… (direct link, Google Drive or Dropbox)" autocomplete="off">' +
      '<p class="welcome-description">Make sure the link is public ("anyone with the link"). Videos up to 30 minutes work best with clear speech, such as sermons, podcasts and lectures.</p>' +
      '<label>What do you want?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsMode" value="reel" checked hidden>Highlights reel</label><label class="th-size"><input type="radio" name="clipsMode" value="clips" hidden>Separate clips</label></div>' +
      '<p id="clipsModeHelp" class="welcome-description">One short video made from the best parts of your video, joined together.</p>' +
      '<label for="clipsLength" id="clipsLengthLabel">Total length</label>' +
      '<select id="clipsLength"><option value="30">30 seconds</option><option value="60" selected>1 minute</option><option value="120">2 minutes</option><option value="180">3 minutes</option></select>' +
      '<label class="th-check"><input id="clipsOwns" type="checkbox"> I own this video or have permission to use it</label>' +
      '<button id="clipsFind" class="primary-btn" type="button">Find the best moments · 1 credit per minute of video</button>' +
      '<p id="clipsMessage" class="message" aria-live="polite"></p><div id="clipsResults"></div>';
    $("clipsFind").addEventListener("click", find);
    box.querySelectorAll('input[name="clipsMode"]').forEach(function (r) {
      r.addEventListener("change", function () {
        box.querySelectorAll(".th-sizes .th-size").forEach(function (l) { l.classList.toggle("on", l.contains(r) ? r.checked : !r.checked); });
        var reel = r.value === "reel";
        $("clipsLengthLabel").textContent = reel ? "Total length" : "Longest clip";
        $("clipsModeHelp").textContent = reel ? "One short video made from the best parts of your video, joined together." : "Up to 3 separate clips, each one unbroken piece of the video.";
      });
    });
    $("clipsResults").addEventListener("click", function (e) {
      var card = e.target.closest(".clip-card");
      if (!card) return;
      if (e.target.closest(".clip-make")) make(card);
      var cp = e.target.closest(".clip-copy");
      if (cp) copyText(cp.dataset.text).then(function (ok) { toast(ok ? "Copied" : "Could not copy"); });
    });
  }

  return { mount: mount };
})();
