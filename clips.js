// AUCTIFEX Clips (W.F 79): paste a video link, get the best moments, make clips.
// Uses app.js helpers: $, supabaseClient, showMessage, copyText, toast, go.
window.Clips = (function () {
  var MAX_CUTS = 6, MAX_UPLOAD = 500 * 1024 * 1024;
  var state = { upload: "", analysisId: "", cuts: 0, url: "", moments: [], reel: null, mode: "reel", maxSeconds: 60, busy: false };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

  // Progress bar under a message element, driven by real percentages from the server
  function makeBar(msg) {
    var bar = document.createElement("div");
    bar.className = "clip-bar";
    bar.innerHTML = '<div class="clip-bar-fill"></div>';
    msg.insertAdjacentElement("afterend", bar);
    return {
      set: function (pct, text) {
        bar.firstChild.style.width = pct + "%";
        showMessage(msg, text + " · " + pct + "%", "success");
      },
      remove: function () { bar.remove(); }
    };
  }

  async function call(body) {
    var res = await supabaseClient.functions.invoke("clever-action", { body: body });
    if (res.error) throw new Error(await failText(res.error));
    if (res.data && res.data.error && !res.data.status) throw new Error(res.data.error);
    return res.data;
  }

  // Asks the server how far along the job is, every second or so, until it finishes
  async function track(jobId, msg, firstText) {
    var bar = makeBar(msg), fails = 0, t0 = Date.now();
    bar.set(0, firstText);
    try {
      for (;;) {
        await new Promise(function (ok) { setTimeout(ok, 1200); });
        if (Date.now() - t0 > 15 * 60 * 1000) throw new Error("This is taking too long. Please try again, or use a shorter video.");
        var d;
        try { d = await call({ action: "status", jobId: jobId }); fails = 0; }
        catch (e) { if (++fails >= 6) throw e; continue; }
        if (d.status === "error") throw new Error(d.error || "Something went wrong.");
        bar.set(Math.min(100, d.percent || 0), d.stage || "Working");
        if (d.status === "done") return d;
      }
    } finally { bar.remove(); }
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

  // Sends the phone's video straight to storage with a short-lived signed link, showing real upload progress
  async function uploadFile(file, msg) {
    var d = await call({ action: "upload_start", name: file.name, size: file.size });
    var bar = makeBar(msg);
    try {
      bar.set(0, "Uploading your video");
      await new Promise(function (ok, bad) {
        var x = new XMLHttpRequest();
        x.open("PUT", d.putUrl);
        x.upload.onprogress = function (e) { if (e.lengthComputable) bar.set(Math.min(99, Math.round(e.loaded / e.total * 100)), "Uploading your video"); };
        x.onload = function () { x.status >= 200 && x.status < 300 ? ok() : bad(new Error("The upload failed (" + x.status + "). Please try again.")); };
        x.onerror = function () { bad(new Error("The upload was interrupted. Check your connection and try again.")); };
        x.send(file);
      });
    } finally { bar.remove(); }
    return d.key;
  }

  async function find() {
    if (state.busy) return;
    var msg = $("clipsMessage");
    if (!currentUser) { requireLogin("Log in to make clips.", "home"); return; }
    var fromFile = document.querySelector('input[name="clipsSrc"]:checked').value === "file";
    var url = fromFile ? "" : $("clipsUrl").value.trim(), file = fromFile ? $("clipsFile").files[0] : null;
    if (fromFile && !file) return showMessage(msg, "Choose a video from your phone first.");
    if (fromFile && file.size > MAX_UPLOAD) return showMessage(msg, "That video is over 500 MB. Please choose a smaller one.");
    if (!fromFile && !/^https:\/\//i.test(url)) return showMessage(msg, "Paste a full link that starts with https://");
    if (!$("clipsOwns").checked) return showMessage(msg, "Please confirm you have the right to use this video.");
    state.busy = true; state.url = url; state.upload = "";
    state.maxSeconds = +$("clipsLength").value;
    state.mode = document.querySelector('input[name="clipsMode"]:checked').value;
    state.reel = null; state.moments = [];
    $("clipsFind").disabled = true;
    $("clipsResults").innerHTML = "";
    try {
      showMessage(msg, "Starting...", "success");
      if (fromFile) state.upload = await uploadFile(file, msg);
      var started = await call({ url: url, upload: state.upload || undefined, owns: true, count: state.mode === "clips" ? +$("clipsCount").value : 3, maxSeconds: state.maxSeconds, mode: state.mode });
      var data = await track(started.jobId, msg, "Starting");
      state.analysisId = started.jobId; state.cuts = 0; state.duration = data.duration || 0;
      if (!data.success) throw new Error(data.error || "Could not look at this video.");
      state.moments = data.moments || [];
      state.reel = data.reel || null;
      (state.reel ? state.reel.parts : state.moments).forEach(function (p) { p.os = p.start; p.oe = p.end; }); // remember what the AI wrote subtitles for
      var n = state.reel ? 1 : state.moments.length;
      showMessage(msg, (state.reel ? "Your highlights reel is ready to make" : "Found " + n + " clip" + (n === 1 ? "" : "s")) + " from your " + data.minutes + "-minute video. " + data.cost + " credit" + (data.cost === 1 ? "" : "s") + " used.", "success");
      render();
      if (window.logWork) window.logWork();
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
        '<label class="th-check"><input type="checkbox" class="clip-captions" checked> Add subtitles (the spoken words on screen)</label>' +
        '<details class="clip-edit"><summary>Trim and edit subtitles</summary><div class="clip-edit-body"></div></details>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make highlights reel</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(t) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
      refreshEdits();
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
        '<details class="clip-edit"><summary>Trim and edit subtitles</summary><div class="clip-edit-body"></div></details>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make clip</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(text) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
    }).join("");
    refreshEdits();
  }

  // ---- Trim and subtitle editing (W.F 88): all done on the phone, the server just cuts what it is told ----
  function partsOf(card) { return state.reel ? state.reel.parts : [state.moments[+card.dataset.i]]; }
  function trimRow(which, label, t) {
    return '<div class="clip-trim-row"><span>' + label + " " + mmss(t) + '</span>' +
      '<button type="button" class="secondary-btn clip-nudge" data-which="' + which + '" data-d="-1">-1s</button>' +
      '<button type="button" class="secondary-btn clip-nudge" data-which="' + which + '" data-d="1">+1s</button></div>';
  }
  function editBody(card) {
    var h = "";
    partsOf(card).forEach(function (p, pi) {
      h += '<div class="clip-trim" data-p="' + pi + '"><strong>' + (state.reel ? "Part " + (pi + 1) : "Length") + "</strong>" + trimRow("start", "Starts", p.start) + trimRow("end", "Ends", p.end) + "</div>";
      (p.lines || []).forEach(function (l, li) {
        if (l.end <= p.start || l.start >= p.end) return;
        h += '<div class="clip-line-row"><input type="text" class="clip-line" maxlength="90" data-p="' + pi + '" data-l="' + li + '" value="' + esc(l.text) + '">' +
          '<button type="button" class="secondary-btn clip-line-del" data-p="' + pi + '" data-l="' + li + '" aria-label="Remove this subtitle line">x</button></div>';
      });
    });
    h += '<p class="welcome-description">Fix any wrong word in the subtitles. If you make a clip longer, subtitles for the new seconds are written for you when you make the clip (it takes a little longer).</p>';
    card.querySelector(".clip-edit-body").innerHTML = h;
  }
  function refreshEdits() {
    $("clipsResults").querySelectorAll(".clip-card").forEach(editBody);
  }
  function updateKicker(card) {
    var ps = partsOf(card), total = ps.reduce(function (t, p) { return t + (p.end - p.start); }, 0), k = card.querySelector(".th-kicker");
    if (state.reel) { state.reel.seconds = Math.round(total); k.textContent = "Highlights reel · " + ps.length + " parts · " + Math.round(total) + " sec"; }
    else { var m = ps[0]; k.textContent = "Clip " + (+card.dataset.i + 1) + " · " + mmss(m.start) + " to " + mmss(m.end) + " (" + Math.round(m.end - m.start) + " sec)"; }
  }
  function nudge(card, pi, which, d) {
    var ps = partsOf(card), p = ps[pi], s = p.start, e = p.end;
    if (which === "start") s = Math.max(0, s + d); else e = e + d;
    if (state.duration) e = Math.min(e, state.duration);
    if (ps[pi - 1] && s < ps[pi - 1].end) s = ps[pi - 1].end;
    if (ps[pi + 1] && e > ps[pi + 1].start) e = ps[pi + 1].start;
    if (e - s < 3) return toast("A part must be at least 3 seconds long.");
    var total = ps.reduce(function (t, q, i) { return t + (i === pi ? e - s : q.end - q.start); }, 0);
    if (total > 180) return toast("The total length can be at most 3 minutes.");
    p.start = Math.round(s * 10) / 10; p.end = Math.round(e * 10) / 10;
    editBody(card); updateKicker(card);
  }

  async function make(card) {
    var m = state.reel ? { parts: state.reel.parts } : state.moments[+card.dataset.i], msg = card.querySelector("p.message"), btn = card.querySelector(".clip-make");
    btn.disabled = true;
    try {
      var started = await call({ action: "cut_start", analysisId: state.analysisId, url: state.url, upload: state.upload || undefined, owns: true, start: m.start, end: m.end, lines: m.lines, parts: m.parts, orig: (m.parts || [m]).map(function (p) { return { start: p.os, end: p.oe }; }), vertical: card.querySelector(".clip-vertical").checked, captions: card.querySelector(".clip-captions").checked });
      await track(started.jobId, msg, "Starting");
      // Fetch directly: the helper turns video replies into text, which breaks the file
      var sess = await supabaseClient.auth.getSession();
      var token = sess.data && sess.data.session && sess.data.session.access_token;
      if (!token) throw new Error("Please log in again.");
      var r = await fetch(SUPABASE_URL + "/functions/v1/clever-action", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ action: "file", jobId: started.jobId })
      });
      if (!r.ok) {
        var d = await r.json().catch(function () { return null; });
        throw new Error((d && d.error) || "Could not get the clip (" + r.status + ").");
      }
      var res = { data: await r.blob() };
      var href = URL.createObjectURL(res.data), name = "auctifex-clip-" + (+card.dataset.i + 1) + ".mp4";
      var info = state.reel || m;
      card.querySelector(".clip-out").innerHTML = '<video controls playsinline preload="auto" src="' + href + '#t=0.3"></video>' +
        '<div class="th-actions"><a class="primary-btn th-btn" download="' + name + '" href="' + href + '">Download clip</a>' +
        '<button type="button" class="secondary-btn clip-share">Share to an app</button>' +
        '<button type="button" class="secondary-btn clip-schedule">Schedule a post</button></div>';
      card._blob = res.data; card._name = name;
      state.cuts++;
      showMessage(msg, "Your clip is ready. " + state.cuts + " of " + MAX_CUTS + " cuts used for this search.", "success");
      if (window.logWork) window.logWork();
    } catch (e) {
      showMessage(msg, e.message);
    } finally { btn.disabled = false; }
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
      '<label>Where is your video?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsSrc" value="link" checked hidden>Paste a link</label><label class="th-size"><input type="radio" name="clipsSrc" value="file" hidden>Upload from phone</label></div>' +
      '<div id="clipsFileBox" class="hidden"><label for="clipsFile">Video from your phone</label><input id="clipsFile" type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*">' +
      '<p class="welcome-description">Up to 500 MB and 60 minutes. Best on Wi-Fi. Your upload is deleted after 7 days.</p></div>' +
      '<div id="clipsLinkBox">' +
      '<label for="clipsUrl">Video link</label>' +
      '<input id="clipsUrl" type="url" placeholder="https://… (Drive, Dropbox, YouTube, TikTok…)" autocomplete="off">' +
      '<p class="welcome-description">Works with Google Drive, Dropbox and direct video links. Make sure the link is public ("anyone with the link"). YouTube, TikTok, Instagram, Facebook and X links also work but are <b>experimental</b> and may be blocked by the site. Videos up to 60 minutes work best, with clear speech such as sermons, podcasts and lectures.</p><p id="clipsSocialNote" class="message hidden">Experimental: this site sometimes blocks downloads. If it fails, use a Google Drive link instead.</p></div>' +
      '<label>What do you want?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsMode" value="reel" checked hidden>Highlights reel</label><label class="th-size"><input type="radio" name="clipsMode" value="clips" hidden>Separate clips</label></div>' +
      '<p id="clipsModeHelp" class="welcome-description">One short video made from the best parts of your video, joined together.</p>' +
      '<label for="clipsLength" id="clipsLengthLabel">Total length</label>' +
      '<select id="clipsLength"><option value="30">30 seconds</option><option value="60" selected>1 minute</option><option value="120">2 minutes</option><option value="180">3 minutes</option></select>' +
      '<label class="th-check"><input id="clipsOwns" type="checkbox"> I own this video or have permission to use it</label>' +
      '<div id="clipsCountBox" class="hidden"><label for="clipsCount">How many clips?</label><select id="clipsCount"><option value="1">1 clip</option><option value="2">2 clips</option><option value="3" selected>3 clips</option></select></div>' +
      '<button id="clipsFind" class="primary-btn" type="button">Find the best moments · 1 credit per minute of video</button>' +
      '<p id="clipsMessage" class="message" aria-live="polite"></p><div id="clipsResults"></div>';
    $("clipsFind").addEventListener("click", find);
    box.querySelectorAll('input[name="clipsSrc"]').forEach(function (r) {
      r.addEventListener("change", function () {
        var file = r.value === "file";
        box.querySelectorAll('input[name="clipsSrc"]').forEach(function (x) { x.parentNode.classList.toggle("on", x.checked); });
        $("clipsFileBox").classList.toggle("hidden", !file);
        $("clipsLinkBox").classList.toggle("hidden", file);
      });
    });
    $("clipsUrl").addEventListener("input", function () {
      var social = /^https?:\/\/([^\/]+\.)?(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com)(\/|$)/i.test($("clipsUrl").value.trim());
      $("clipsSocialNote").classList.toggle("hidden", !social);
    });
    box.querySelectorAll('input[name="clipsMode"]').forEach(function (r) {
      r.addEventListener("change", function () {
        box.querySelectorAll(".th-sizes .th-size").forEach(function (l) { l.classList.toggle("on", l.contains(r) ? r.checked : !r.checked); });
        var reel = r.value === "reel";
        $("clipsCountBox").classList.toggle("hidden", reel);
        $("clipsLengthLabel").textContent = reel ? "Total length" : "Longest clip";
        $("clipsModeHelp").textContent = reel ? "One short video made from the best parts of your video, joined together." : "Separate clips, each one unbroken piece of the video. You choose how many (up to 3, one credit charge covers all).";
      });
    });
    $("clipsResults").addEventListener("input", function (e) {
      var inp = e.target.closest(".clip-line"), card = e.target.closest(".clip-card");
      if (inp && card) partsOf(card)[+inp.dataset.p].lines[+inp.dataset.l].text = inp.value;
    });
    $("clipsResults").addEventListener("click", function (e) {
      var card = e.target.closest(".clip-card");
      if (!card) return;
      var nu = e.target.closest(".clip-nudge");
      if (nu) nudge(card, +nu.parentNode.parentNode.dataset.p, nu.dataset.which, +nu.dataset.d);
      var del = e.target.closest(".clip-line-del");
      if (del) { partsOf(card)[+del.dataset.p].lines.splice(+del.dataset.l, 1); editBody(card); }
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
