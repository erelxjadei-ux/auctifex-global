// AUCTIFEX Clips (W.F 79): paste a video link, get the best moments, make clips.
// Uses app.js helpers: $, supabaseClient, showMessage, copyText, toast, go.
window.Clips = (function () {
  var state = { url: "", moments: [], reel: null, mode: "reel", maxSeconds: 60, busy: false };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

  // Shows what stage we are at and how long it has been, so waiting feels less like nothing happening
  function progress(msg, stages) {
    var t0 = Date.now();
    function tick() {
      var sec = Math.round((Date.now() - t0) / 1000), text = stages[0][1];
      stages.forEach(function (s) { if (sec >= s[0]) text = s[1]; });
      showMessage(msg, text + " (" + sec + "s)", "success");
    }
    tick();
    var id = setInterval(tick, 1000);
    return function () { clearInterval(id); };
  }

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
    if (!currentUser) { requireLogin("Log in to make clips.", "home"); return; }
    var url = $("clipsUrl").value.trim();
    if (!/^https:\/\//i.test(url)) return showMessage(msg, "Paste a full link that starts with https://");
    if (!$("clipsOwns").checked) return showMessage(msg, "Please confirm you have the right to use this video.");
    state.busy = true; state.url = url;
    state.maxSeconds = +$("clipsLength").value;
    state.mode = document.querySelector('input[name="clipsMode"]:checked').value;
    state.reel = null; state.moments = [];
    $("clipsFind").disabled = true;
    $("clipsResults").innerHTML = "";
    var stop = progress(msg, [[0, "Step 1 of 3: getting your video"], [15, "Step 2 of 3: listening to it"], [45, "Step 3 of 3: picking the best moments. Long videos can take a few minutes, so please keep this page open"]]);
    try {
      var res = await supabaseClient.functions.invoke("clever-action", {
        body: { url: url, owns: true, count: 3, maxSeconds: state.maxSeconds, mode: state.mode }
      });
      if (res.error) throw new Error(await failText(res.error));
      if (!res.data || !res.data.success) throw new Error((res.data && res.data.error) || "Could not look at this video.");
      stop();
      state.moments = res.data.moments || [];
      state.reel = res.data.reel || null;
      var n = state.reel ? 1 : state.moments.length;
      showMessage(msg, (state.reel ? "Your highlights reel is ready to make" : "Found " + n + " clip" + (n === 1 ? "" : "s")) + " from your " + res.data.minutes + "-minute video. " + res.data.cost + " credit" + (res.data.cost === 1 ? "" : "s") + " used.", "success");
      render();
      if (typeof loadProfile === "function") loadProfile();
    } catch (e) {
      stop(); showMessage(msg, e.message);
    } finally {
      stop(); state.busy = false; $("clipsFind").disabled = false;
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
        '<label class="th-check"><input type="checkbox" class="clip-captions" checked> Add subtitles (the spoken words on screen)</label>' +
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
        '<label class="th-check"><input type="checkbox" class="clip-captions" checked> Add subtitles (the spoken words on screen)</label>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make clip</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(text) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
    }).join("");
  }

  async function make(card) {
    var m = state.reel ? { parts: state.reel.parts } : state.moments[+card.dataset.i], msg = card.querySelector("p.message"), btn = card.querySelector(".clip-make");
    btn.disabled = true;
    var stopMake = progress(msg, [[0, "Cutting your clip"], [10, "Adding subtitles and finishing"], [40, "Still working, long clips take a little longer"]]);
    try {
      // Fetch directly: the helper turns video replies into text, which breaks the file
      var sess = await supabaseClient.auth.getSession();
      var token = sess.data && sess.data.session && sess.data.session.access_token;
      if (!token) throw new Error("Please log in again.");
      var r = await fetch(SUPABASE_URL + "/functions/v1/clever-action", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ action: "cut", url: state.url, owns: true, start: m.start, end: m.end, lines: m.lines, parts: m.parts, vertical: card.querySelector(".clip-vertical").checked, captions: card.querySelector(".clip-captions").checked })
      });
      if (!r.ok) {
        var d = await r.json().catch(function () { return null; });
        throw new Error((d && d.error) || "Could not make the clip (" + r.status + ").");
      }
      var res = { data: await r.blob() };
      stopMake();
      var href = URL.createObjectURL(res.data), name = "auctifex-clip-" + (+card.dataset.i + 1) + ".mp4";
      var info = state.reel || m;
      card.querySelector(".clip-out").innerHTML = '<video controls playsinline preload="auto" src="' + href + '#t=0.3"></video>' +
        '<div class="th-actions"><a class="primary-btn th-btn" download="' + name + '" href="' + href + '">Download clip</a>' +
        '<button type="button" class="secondary-btn clip-share">Share to an app</button>' +
        '<button type="button" class="secondary-btn clip-schedule">Schedule a post</button></div>';
      card._blob = res.data; card._name = name;
      showMessage(msg, "Your clip is ready.", "success");
    } catch (e) {
      stopMake(); showMessage(msg, e.message);
    } finally { stopMake(); btn.disabled = false; }
  }

  function info(card) { return state.reel || state.moments[+card.dataset.i] || {}; }
  function captionText(i) { return (i.title || "") + "\n\n" + (i.summary || "") + "\n\n" + (i.tags || []).map(function (t) { return "#" + t; }).join(" "); }

  async function share(card) {
    var msg = card.querySelector("p.message");
    try {
      var file = new File([card._blob], card._name, { type: "video/mp4" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: info(card).title, text: captionText(info(card)) });
      } else {
        showMessage(msg, "Your browser can't share files directly. Use Download clip, then post it from your gallery.");
      }
    } catch (e) {
      if (e && e.name !== "AbortError") showMessage(msg, "Could not open sharing. Use Download clip instead.");
    }
  }

  // Fills the Scheduled posts form so the caption is ready; the clip itself is downloaded to post
  function schedule(card) {
    var i = info(card);
    go("reminders");
    $("reminderTitle").value = ("Post clip: " + (i.title || "")).slice(0, 200);
    $("reminderNote").value = ((i.summary || "") + "\n\n" + (i.tags || []).map(function (t) { return "#" + t; }).join(" ")).trim();
    toast("Caption added. Pick a time, and download your clip to post it.");
  }

  function mount() {
    var box = $("clipsStudio");
    if (!box || box.dataset.ready) return;
    box.dataset.ready = "1";
    box.innerHTML =
      '<label for="clipsUrl">Video link</label>' +
      '<input id="clipsUrl" type="url" placeholder="https://… (Drive, Dropbox, YouTube, TikTok…)" autocomplete="off">' +
      '<p class="welcome-description">Works with Google Drive, Dropbox and direct video links. Make sure the link is public ("anyone with the link"). YouTube, TikTok, Instagram, Facebook and X links also work but are <b>experimental</b> and may be blocked by the site. Videos up to 30 minutes work best, with clear speech such as sermons, podcasts and lectures.</p><p id="clipsSocialNote" class="message hidden">Experimental: this site sometimes blocks downloads. If it fails, use a Google Drive link instead.</p>' +
      '<label>What do you want?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsMode" value="reel" checked hidden>Highlights reel</label><label class="th-size"><input type="radio" name="clipsMode" value="clips" hidden>Separate clips</label></div>' +
      '<p id="clipsModeHelp" class="welcome-description">One short video made from the best parts of your video, joined together.</p>' +
      '<label for="clipsLength" id="clipsLengthLabel">Total length</label>' +
      '<select id="clipsLength"><option value="30">30 seconds</option><option value="60" selected>1 minute</option><option value="120">2 minutes</option><option value="180">3 minutes</option></select>' +
      '<label class="th-check"><input id="clipsOwns" type="checkbox"> I own this video or have permission to use it</label>' +
      '<button id="clipsFind" class="primary-btn" type="button">Find the best moments · 1 credit per minute of video</button>' +
      '<p id="clipsMessage" class="message" aria-live="polite"></p><div id="clipsResults"></div>';
    $("clipsFind").addEventListener("click", find);
    $("clipsUrl").addEventListener("input", function () {
      var social = /^https?:\/\/([^\/]+\.)?(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com)(\/|$)/i.test($("clipsUrl").value.trim());
      $("clipsSocialNote").classList.toggle("hidden", !social);
    });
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
      if (e.target.closest(".clip-share")) share(card);
      if (e.target.closest(".clip-schedule")) schedule(card);
      var cp = e.target.closest(".clip-copy");
      if (cp) copyText(cp.dataset.text).then(function (ok) { toast(ok ? "Copied" : "Could not copy"); });
    });
  }

  setTimeout(function () { var p = document.getElementById("clipsPanel"); if (p && !p.classList.contains("hidden")) mount(); }, 0);
  return { mount: mount };
})();
