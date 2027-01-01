// AUCTIFEX Clips (W.F 79): paste a video link, get the best moments, make clips.
// Uses app.js helpers: $, supabaseClient, showMessage, copyText, toast, go.
window.Clips = (function () {
  var MAX_CUTS = 6, MAX_UPLOAD = 500 * 1024 * 1024;
  var state = { brand: {}, cutsBy: {}, batches: 1, minutes: 0, moreOf: "", upload: "", analysisId: "", cuts: 0, url: "", moments: [], reels: [], mode: "reel", maxSeconds: 60, busy: false };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // A short summary of each finished search goes into History (the videos themselves are not kept)
  function noteSearch(items, reel, minutes, cost, more) {
    try {
      var n = items.length;
      var title = "Clips: " + n + " " + (reel ? "reel" : "clip") + (n === 1 ? "" : "s") + (more ? " (more)" : "") + " from a " + minutes + "-minute video";
      var rows = items.map(function (m, i) {
        if (reel) return (i + 1) + ". " + (m.title || "Highlights reel");
        return (i + 1) + ". " + (m.title || "Clip") + " (" + mmss(m.start) + " to " + mmss(m.end) + ")" + (m.summary ? "\n   " + m.summary : "");
      });
      var text = rows.join("\n") + "\n\n" + cost + " credit" + (cost === 1 ? "" : "s") + " used. The video files are not kept here, so download your clips when they are ready.";
      if (window.saveClipsNote) window.saveClipsNote(title, text); else if (window.logWork) window.logWork();
    } catch (e) { if (window.logWork) window.logWork(); }
  }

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

  // iPhones sometimes give files a missing or unusual name (or HEIC photos): make a safe name from the file type
  var TYPE_EXT = { "video/quicktime": "mov", "video/mp4": "mp4", "video/x-m4v": "m4v", "video/webm": "webm", "video/x-matroska": "mkv",
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
    "audio/aac": "aac", "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg" };
  function safeName(file) {
    var name = String(file.name || ""), m = name.match(/\.([A-Za-z0-9]{2,5})$/), ext = m ? m[1].toLowerCase() : "";
    if (ext === "jpeg") ext = "jpg";
    var fromType = TYPE_EXT[String(file.type || "").toLowerCase()];
    if (!ext && fromType) return (name || "file") + "." + fromType;
    return name;
  }

  // Sends the phone's video straight to storage with a short-lived signed link, showing real upload progress
  async function uploadFile(file, msg) {
    var d = await call({ action: "upload_start", name: safeName(file), size: file.size });
    var bar = makeBar(msg);
    try {
      bar.set(0, "Uploading your video");
      await putFile(d.putUrl, file, function (pct) { bar.set(Math.min(99, pct), "Uploading your video"); });
    } finally { bar.remove(); }
    return d.key;
  }

  function putFile(putUrl, file, onPct) {
    return new Promise(function (ok, bad) {
      var x = new XMLHttpRequest();
      x.open("PUT", putUrl);
      x.upload.onprogress = function (e) { if (e.lengthComputable && onPct) onPct(Math.round(e.loaded / e.total * 100)); };
      x.onload = function () { x.status >= 200 && x.status < 300 ? ok() : bad(new Error("The upload failed (" + x.status + "). Please try again.")); };
      x.onerror = function () { bad(new Error("The upload was interrupted. Check your connection and try again.")); };
      x.send(file);
    });
  }

  // ---- Logo and music (W.F 90): saved once per person, used when making clips ----
  function brandFromUser() {
    var u = (typeof currentUser !== "undefined" && currentUser) || {}, b = (u.user_metadata && u.user_metadata.clips_brand) || {};
    state.brand = { logo: !!b.logo, music: !!b.music, logoName: b.logoName || "", musicName: b.musicName || "", pos: b.pos || "br", size: b.size || "medium", vol: b.vol || "low" };
  }
  function syncBrandRows() {
    var root = $("clipsResults");
    root.querySelectorAll(".clip-brand-logo").forEach(function (el) { el.classList.toggle("hidden", !state.brand.logo); });
    root.querySelectorAll(".clip-brand-music").forEach(function (el) { el.classList.toggle("hidden", !state.brand.music); });
  }
  function paintBrand() {
    var b = state.brand;
    if (!$("clipsLogoStatus")) return;
    $("clipsLogoStatus").textContent = b.logo ? "Saved logo: " + (b.logoName || "your logo") : "No logo saved yet.";
    $("clipsMusicStatus").textContent = b.music ? "Saved music: " + (b.musicName || "your track") : "No music saved yet.";
    $("clipsLogoRemove").classList.toggle("hidden", !b.logo);
    $("clipsMusicRemove").classList.toggle("hidden", !b.music);
    $("clipsLogoPos").value = b.pos; $("clipsLogoSize").value = b.size; $("clipsMusicVol").value = b.vol;
    syncBrandRows();
  }
  async function saveBrand() {
    try {
      await supabaseClient.auth.updateUser({ data: { clips_brand: state.brand } });
      if (currentUser) currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, { clips_brand: state.brand });
    } catch (e) { /* the choice still works on this screen */ }
  }
  async function brandUpload(kind) {
    var input = $(kind === "logo" ? "clipsLogoFile" : "clipsMusicFile"), file = input.files[0], status = $(kind === "logo" ? "clipsLogoStatus" : "clipsMusicStatus");
    if (!file) return;
    if (!currentUser) { requireLogin("Log in to save your logo and music.", "home"); return; }
    if (/\.(heic|heif)$/i.test(file.name || "") || /heic|heif/i.test(file.type || "")) {
      status.textContent = "This photo is in an iPhone-only format (HEIC). Please choose a screenshot, a png or a jpg instead.";
      input.value = ""; return;
    }
    try {
      status.textContent = "Uploading 0%";
      var d = await call({ action: "brand_upload", kind: kind, name: safeName(file), size: file.size });
      await putFile(d.putUrl, file, function (pct) { status.textContent = "Uploading " + Math.min(99, pct) + "%"; });
      state.brand[kind] = true; state.brand[kind + "Name"] = file.name;
      await saveBrand();
    } catch (e) { status.textContent = e.message; input.value = ""; return; }
    input.value = ""; paintBrand();
  }
  async function brandLink(kind) {
    var input = $(kind === "logo" ? "clipsLogoLink" : "clipsMusicLink"), status = $(kind === "logo" ? "clipsLogoStatus" : "clipsMusicStatus"), link = input.value.trim();
    if (!/^https:\/\//i.test(link)) { status.textContent = "Paste a full link that starts with https://"; return; }
    if (!currentUser) { requireLogin("Log in to save your logo and music.", "home"); return; }
    $(kind === "logo" ? "clipsLogoLinkSave" : "clipsMusicLinkSave").disabled = true;
    try {
      status.textContent = "Saving from your link...";
      await call({ action: "brand_link", kind: kind, url: link });
      var name = "";
      try { name = decodeURIComponent(new URL(link).pathname.split("/").filter(Boolean).pop() || ""); } catch (e) { name = ""; }
      state.brand[kind] = true; state.brand[kind + "Name"] = name || "from your link";
      await saveBrand(); input.value = ""; paintBrand();
    } catch (e) { status.textContent = e.message; }
    finally { $(kind === "logo" ? "clipsLogoLinkSave" : "clipsMusicLinkSave").disabled = false; }
  }
  async function brandRemove(kind) {
    try { await call({ action: "brand_remove", kind: kind }); } catch (e) { /* if it fails the file is simply not used */ }
    state.brand[kind] = false; state.brand[kind + "Name"] = ""; await saveBrand(); paintBrand();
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
    state.reels = []; state.moments = []; state.sections = []; state.cutsBy = {}; state.batches = 1; paintSections();
    brandFromUser(); paintBrand();
    $("clipsMoreBox").classList.add("hidden");
    $("clipsFind").disabled = true;
    $("clipsResults").innerHTML = "";
    try {
      showMessage(msg, "Starting...", "success");
      if (fromFile) state.upload = await uploadFile(file, msg);
      var started = await call({ url: url, upload: state.upload || undefined, owns: true, count: state.mode === "clips" ? +$("clipsCount").value : 3, maxSeconds: state.maxSeconds, mode: state.mode });
      var data = await track(started.jobId, msg, "Starting");
      state.analysisId = started.jobId; state.moreOf = started.jobId; state.minutes = data.minutes || 1; state.duration = data.duration || 0;
      if (!data.success) throw new Error(data.error || "Could not look at this video.");
      state.moments = data.moments || [];
      state.reels = data.reels || (data.reel ? [data.reel] : []);
      state.sections = data.sections || [];
      state.reels.forEach(function (r) { r.aid = started.jobId; });
      (isReel() ? [].concat.apply([], state.reels.map(function (r) { return r.parts; })) : state.moments).forEach(function (p) { if (p.os == null) { p.os = p.start; p.oe = p.end; } p.aid = started.jobId; }); // remember what the AI wrote subtitles for
      var n = isReel() ? state.reels.length : state.moments.length;
      showMessage(msg, (isReel() ? "Found " + n + " highlights reel" + (n === 1 ? "" : "s") : "Found " + n + " clip" + (n === 1 ? "" : "s")) + " from your " + data.minutes + "-minute video. " + data.cost + " credit" + (data.cost === 1 ? "" : "s") + " used.", "success");
      render(); paintSections();
      noteSearch(isReel() ? state.reels : state.moments, isReel(), data.minutes || 1, data.cost || 0, false);
      if (typeof loadProfile === "function") loadProfile();
    } catch (e) {
      showMessage(msg, e.message);
    } finally {
      state.busy = false; $("clipsFind").disabled = false;
    }
  }

  function isReel() { return state.reels.length > 0; }

  function updateMoreBox() {
    var show = (isReel() || state.moments.length > 0) && state.batches < 4;
    $("clipsMoreBox").classList.toggle("hidden", !show);
    if (!show) return;
    var cost = Math.max(1, Math.ceil((state.minutes || 1) / 10));
    $("clipsMore").textContent = (isReel() ? "Find 3 more reels · " : "Find 3 more clips · ") + cost + " credit" + (cost === 1 ? "" : "s");
    $("clipsMoreNote").textContent = "Looks for new moments that don't repeat the clips above.";
  }

  async function findMore() {
    if (state.busy) return;
    var msg = $("clipsMessage"), reelMode = isReel();
    state.busy = true; $("clipsMore").disabled = true; $("clipsFind").disabled = true;
    try {
      showMessage(msg, "Starting...", "success");
      var started = await call({ url: state.url, upload: state.upload || undefined, owns: true, count: 3, maxSeconds: state.maxSeconds, mode: reelMode ? "reel" : "clips", more: true, moreOf: state.moreOf,
        avoid: (reelMode ? [].concat.apply([], state.reels.map(function (r) { return r.parts; })) : state.moments).map(function (m) { return [Math.min(m.os, m.start), Math.max(m.oe, m.end)]; }) });
      var data = await track(started.jobId, msg, "Starting");
      if (!data.success) throw new Error(data.error || "Could not find more clips.");
      var fresh = reelMode ? (data.reels || (data.reel ? [data.reel] : [])) : (data.moments || []), from = reelMode ? state.reels.length : state.moments.length;
      fresh.forEach(function (x) { if (reelMode) x.aid = started.jobId; (reelMode ? x.parts : [x]).forEach(function (p) { if (p.os == null) { p.os = p.start; p.oe = p.end; } p.aid = started.jobId; }); });
      if (reelMode) state.reels = state.reels.concat(fresh); else state.moments = state.moments.concat(fresh);
      state.moreOf = started.jobId; state.batches++;
      showMessage(msg, "Found " + fresh.length + " more " + (reelMode ? "reel" : "clip") + (fresh.length === 1 ? "" : "s") + ". " + data.cost + " credit" + (data.cost === 1 ? "" : "s") + " used.", "success");
      $("clipsResults").insertAdjacentHTML("beforeend", fresh.map(function (m, k) { return reelMode ? reelHtml(m, from + k) : cardHtml(m, from + k); }).join(""));
      refreshEdits(); syncBrandRows(); updateMoreBox();
      noteSearch(fresh, reelMode, state.minutes || 1, data.cost || 0, true);
      if (typeof loadProfile === "function") loadProfile();
    } catch (e) {
      showMessage(msg, e.message);
    } finally {
      state.busy = false; $("clipsMore").disabled = false; $("clipsFind").disabled = false;
    }
  }

  // ---- Choose your own sections (W.F 93): the AI lists the chapters of the video; the user ticks the ones to clip ----
  function paintSections() {
    var box = $("clipsSections");
    if (!box) return;
    var list = state.sections || [];
    if (!(isReel() || (state.moments && state.moments.length))) { box.innerHTML = ""; box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    var go = isReel() ? "Make my own reel from the ticked sections" : "Add the ticked sections as clips";
    var body = "";
    if (list.length) {
      body += '<p class="welcome-description">Tick up to ' + (isReel() ? 6 : 3) + ' sections. ' + (isReel() ? "Your reel is built from the start of each ticked section, sharing your chosen total length between them." : "Each clip starts at the beginning of the section and runs up to your chosen length.") + " No extra credits are used.</p>" +
        list.map(function (x, i) {
          return '<label class="th-check clip-sec"><input type="checkbox" class="clip-sec-pick" data-s="' + i + '"><span><b>' + mmss(x.start) + "–" + mmss(x.end) + " · " + esc(x.title) + "</b><br>" + esc(x.summary) + ' <span class="clip-sec-len">(' + Math.round(x.end - x.start) + " sec)</span></span></label>";
        }).join("") +
        '<div class="th-actions"><button type="button" class="secondary-btn clip-sec-go">' + go + "</button></div>";
    } else {
      body += '<p class="welcome-description">No section list was made for this video, but you can still choose your own times below.</p>';
    }
    body += '<p class="th-kicker">Or choose your own section</p>' +
      '<p class="welcome-description">Pick the start and end time. A part can be 3 seconds to 3 minutes long. No extra credits are used.</p>' +
      '<p class="welcome-description">Slide each line left or right to set the minutes and seconds.</p>' +
      '<div class="vw-row">' + wheelGroup("clipsOwnFrom", "From", 0) + wheelGroup("clipsOwnTo", "To", 30) + '<div class="vw-mid"><span>Length</span><b id="clipsOwnLen"></b></div></div>' +
      '<input type="text" id="clipsOwnNote" maxlength="70" placeholder="Short note about it (optional)" autocomplete="off">' +
      '<div class="th-actions"><button type="button" class="secondary-btn clip-own-go">' + (isReel() ? "Add this part to my own reel" : "Add this as a clip") + "</button></div>";
    box.innerHTML = '<details class="clip-edit" open><summary>Choose your own sections' + (list.length ? " (" + list.length + " suggested)" : "") + '</summary><div class="clip-edit-body">' + body + "</div></details>";
    vwInit();
  }

  // ---- Sideways time strips for minutes and seconds (replace typing times) ----
  var VW_STEP = 64; // one button (56px) plus the gap (8px), as in style.css
  function wheelCol(unit, count, cur) {
    var h = "";
    for (var i = 0; i < count; i++) h += '<button type="button" class="tw-i vw-i' + (i === cur ? " on" : "") + '">' + (unit === "s" ? String(i).padStart(2, "0") : i) + "</button>";
    return '<div class="vw-line"><span>' + (unit === "m" ? "Min" : "Sec") + '</span><div class="tw vw" data-n="' + count + '" data-cur="' + cur + '">' + h + "</div></div>";
  }
  function wheelGroup(id, label, startSec) {
    var maxM = state.duration ? Math.min(180, Math.floor(state.duration / 60)) : 180;
    return '<div class="vw-group"><span class="vw-label">' + label + '</span>' + wheelCol("m", maxM + 1, Math.floor(startSec / 60)) + wheelCol("s", 60, startSec % 60) + '<input type="hidden" id="' + id + '" value="' + mmss(startSec) + '"></div>';
  }
  function vwValue(col) { return Math.max(0, Math.min(+col.dataset.n - 1, Math.round(col.scrollLeft / VW_STEP))); }
  function vwMark(col, i) { col.querySelectorAll(".vw-i").forEach(function (e, k) { e.classList.toggle("on", k === i); }); }
  function vwSync() {
    var out = {};
    ["clipsOwnFrom", "clipsOwnTo"].forEach(function (id) {
      var inp = $(id); if (!inp) return;
      var cols = inp.parentNode.querySelectorAll(".vw"), m = +cols[0].dataset.cur, sc = +cols[1].dataset.cur;
      inp.value = m + ":" + String(sc).padStart(2, "0"); out[id] = m * 60 + sc;
    });
    var len = $("clipsOwnLen"); if (!len || out.clipsOwnFrom == null) return;
    var d = out.clipsOwnTo - out.clipsOwnFrom;
    len.textContent = d < 3 ? "too short" : d > 180 ? "too long" : (d >= 60 ? Math.floor(d / 60) + " min " + (d % 60) + " s" : d + " s");
    len.classList.toggle("bad", d < 3 || d > 180);
  }
  function vwInit() {
    var box = $("clipsSections"); if (!box) return;
    box.querySelectorAll(".vw").forEach(function (col) { col.scrollLeft = (+col.dataset.cur || 0) * VW_STEP; });
    vwSync();
  }
  function vwScroll(e) {
    var col = e.target; if (!col.classList || !col.classList.contains("vw") || !col.clientWidth) return;
    var i = vwValue(col); vwMark(col, i); col.dataset.cur = i; vwSync();
  }

  function parseTime(v) {
    v = String(v || "").trim();
    if (!v) return NaN;
    var p = v.split(":").map(Number);
    if (p.some(function (x) { return !isFinite(x) || x < 0; }) || p.length > 3) return NaN;
    return p.reduce(function (t, x) { return t * 60 + x; }, 0);
  }

  function useOwn() {
    var msg = $("clipsMessage"), s = parseTime($("clipsOwnFrom").value), e = parseTime($("clipsOwnTo").value);
    if (isNaN(s) || isNaN(e)) return toast("Type the start and end like 1:30 and 2:45.");
    if (e - s < 3) return toast("The end must be at least 3 seconds after the start.");
    if (e - s > 180) return toast("A part can be 3 minutes at most.");
    if (state.duration && s >= state.duration) return toast("That start is past the end of the video (" + mmss(state.duration) + ").");
    if (state.duration && e > state.duration) e = state.duration;
    var note = $("clipsOwnNote").value.trim().slice(0, 70);
    var m = { start: s, end: e, os: s, oe: Math.round((s + 0.01) * 100) / 100, lines: [], title: note || "My section " + mmss(s) + "–" + mmss(e), summary: note ? "" : "Chosen by you.", tags: [], score: 0, aid: state.analysisId };
    if (isReel()) {
      var mine = myReel();
      if (mine && mine.parts.length >= 6) return toast("A reel can have 6 parts at most.");
      if (!mine) { mine = newMyReel([]); }
      mine.parts.push(m);
      mine.parts.sort(function (a, b) { return a.start - b.start; });
      mine.seconds = Math.round(mine.parts.reduce(function (t, p) { return t + (p.end - p.start); }, 0));
      render();
      showMessage(msg, "Part added to \"My own reel\" at the bottom. Tap Make highlights reel when ready.", "success");
    } else {
      var from = state.moments.length;
      state.moments.push(m);
      $("clipsResults").insertAdjacentHTML("beforeend", cardHtml(m, from));
      refreshEdits(); syncBrandRows(); updateMoreBox();
      showMessage(msg, "Your section was added as a clip. Tap Make clip on it.", "success");
    }
    $("clipsOwnNote").value = "";
  }

  function pickedSections() {
    return Array.prototype.map.call(document.querySelectorAll("#clipsSections .clip-sec-pick:checked"), function (c) { return state.sections[+c.dataset.s]; });
  }

  function useSections() {
    var picks = pickedSections(), msg = $("clipsMessage");
    if (!picks.length) return toast("Tick at least one section first.");
    var max = isReel() ? 6 : 3;
    if (picks.length > max) return toast("Tick at most " + max + " sections.");
    var aid = state.analysisId, target = state.maxSeconds || 60;
    var mk = function (x, len) {
      var e = Math.round(Math.min(x.end, x.start + len) * 10) / 10;
      // no subtitle lines yet: the whole part counts as "new seconds", so they are written when the clip is made
      return { start: x.start, end: e, os: x.start, oe: Math.round((x.start + 0.01) * 100) / 100, lines: [], title: x.title, summary: x.summary, tags: [], score: 0, aid: aid };
    };
    if (isReel()) {
      var share = Math.floor(target / picks.length), parts = picks.map(function (x) { return mk(x, share); }).filter(function (p) { return p.end - p.start >= 3; });
      if (!parts.length) return toast("Those sections are too short.");
      parts.sort(function (a, b) { return a.start - b.start; });
      var old = myReel();
      if (old) state.reels.splice(state.reels.indexOf(old), 1);
      var mine2 = newMyReel(parts);
      mine2.summary = picks.map(function (x) { return x.title; }).join(". ");
      mine2.seconds = Math.round(parts.reduce(function (t, p) { return t + (p.end - p.start); }, 0));
      render();
      showMessage(msg, "Your own reel is built from the sections you ticked (at the bottom). Tap Make highlights reel.", "success");
    } else {
      var from = state.moments.length, added = picks.map(function (x) { return mk(x, target); });
      state.moments = state.moments.concat(added);
      $("clipsResults").insertAdjacentHTML("beforeend", added.map(function (m, k) { return cardHtml(m, from + k); }).join(""));
      refreshEdits(); syncBrandRows(); updateMoreBox();
      showMessage(msg, added.length + " clip" + (added.length === 1 ? "" : "s") + " added from your sections. Tap Make clip on each one.", "success");
    }
    document.querySelectorAll("#clipsSections .clip-sec-pick").forEach(function (c) { c.checked = false; });
  }

  function myReel() { return state.reels.filter(function (r) { return r.custom; })[0] || null; }
  function newMyReel(parts) {
    var r = { title: "My own reel", summary: "Made from the sections you chose.", tags: [], parts: parts, seconds: 0, custom: true, aid: state.analysisId };
    state.reels.push(r);
    return r;
  }

  var BRAND_ROWS = '<label class="th-check clip-brand-logo hidden"><input type="checkbox" class="clip-logo" checked> Add my logo</label>' +
    '<label class="th-check clip-brand-music hidden"><input type="checkbox" class="clip-music" checked> Add my music</label>';

  // W.F 114 and 126: look, camera effect, transition, opening, ending and a moment effect for video clips. Same menus as Photo clips (only what works on video).
  function styleHtml(i) {
    var M = window.FXMENU;
    if (!M) return "";
    function pick(kind, title, list, none) {
      var rows = '<label class="pc-opt"><input type="radio" name="vs_' + kind + '_' + i + '" value="" checked><span><b>' + none[0] + '</b><small>' + none[1] + '</small></span></label>' +
        list.map(function (x, k) {
          var head = x.group && (k === 0 || list[k - 1].group !== x.group) ? '<p class="pc-group">' + esc(x.group) + '</p>' : "";
          return head + '<label class="pc-opt"><input type="radio" name="vs_' + kind + '_' + i + '" value="' + x.id + '"><span><b>' + esc(x.name) + '</b><small>' + esc(x.desc) + '</small></span></label>';
        }).join("");
      return '<details class="clip-edit pc-pick vs-pick"><summary>' + title + ': <b class="pc-cur">' + none[0] + '</b></summary><div class="clip-edit-body pc-list">' + rows + '</div></details>';
    }
    return '<details class="clip-edit"><summary>Style and effects (optional)</summary><div class="clip-edit-body">' +
      pick("look", "Look", M.looks, ["No look", "Keep the original colours."]) +
      '<label>Look strength</label><select class="vs-strength"><option value="light">Light</option><option value="normal" selected>Normal</option><option value="strong">Strong</option></select>' +
      pick("motion", "Camera movement and beat", M.motions.filter(function (x) { return x.video && x.id !== "none" && x.id !== "auto"; }), ["No movement", "Leave the picture as it is."]) +
      pick("effect", "Extra effect (plays before and after your video)", M.effects.filter(function (x) { return x.id !== "none"; }), ["No extra effect", "Nothing added on top."]) +
      pick("vfx", "Moment effect (in the middle, clips of 5 seconds or more)", M.videoFx.filter(function (x) { return x.id !== "none"; }), ["None", "Play the video as it is."]) +
      (isReel() ? pick("transition", "Transition between parts", M.transitions.filter(function (x) { return x.id !== "cut" && x.id !== "mix"; }), ["Cut (no transition)", "Join the parts with a plain cut."]) : "") +
      pick("opening", "Opening (plays before your video starts)", M.openings.filter(function (x) { return x.id !== "none"; }), ["None", "Start with no opening effect."]) +
      pick("ending", "Ending (plays after your video ends)", M.endings.filter(function (x) { return x.id !== "none"; }), ["None", "End with no ending effect."]) +
      '<label class="th-check"><input type="checkbox" class="vs-musicstart"> Start my music from the beginning (otherwise its best part is used)</label>' +
      '<p class="welcome-description">No extra credits. Effects can make the clip take a little longer.</p></div></details>';
  }
  function styleOf(card) {
    function v(kind) { var r = card.querySelector('input[name^="vs_' + kind + '_"]:checked'); return r ? r.value : ""; }
    var el = card.querySelector(".vs-strength"), ms = card.querySelector(".vs-musicstart");
    var st = { look: v("look"), motion: v("motion"), effect: v("effect"), vfx: v("vfx"), transition: v("transition"), opening: v("opening"), ending: v("ending"), strength: el ? el.value : "normal", musicStart: ms && ms.checked ? "start" : "" };
    return st.look || st.motion || st.effect || st.vfx || st.transition || st.opening || st.ending || st.musicStart ? st : undefined;
  }

  function reelHtml(r, i) {
    var t = r.title + "\n\n" + r.summary + "\n\n" + r.tags.map(function (x) { return "#" + x; }).join(" ");
    return '<div class="clip-card" data-i="' + i + '">' +
      '<p class="th-kicker">Highlights reel ' + (i + 1) + " · " + r.parts.length + " parts · " + r.seconds + " sec</p>" +
      "<h3>" + esc(r.title) + "</h3><p>" + esc(r.summary) + "</p>" +
      '<p class="clip-tags">' + r.tags.map(function (x) { return "#" + esc(x); }).join(" ") + "</p>" +
      '<p class="welcome-description">Parts: ' + r.parts.map(function (p) { return mmss(p.start) + "–" + mmss(p.end); }).join(" · ") + "</p>" +
      '<label class="th-check"><input type="checkbox" class="clip-vertical"> Crop to vertical (9:16). Leave unticked to keep the original shape</label>' +
      '<label class="th-check"><input type="checkbox" class="clip-captions" checked> Add subtitles (the spoken words on screen)</label>' +
      styleHtml(i) + BRAND_ROWS +
      '<details class="clip-edit"><summary>Trim and edit subtitles</summary><div class="clip-edit-body clip-trim-body"></div></details>' +
      '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make highlights reel</button>' +
      '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(t) + '">Copy title, summary and tags</button></div>' +
      '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
  }

  function render() {
    $("clipsResults").innerHTML = isReel() ? state.reels.map(reelHtml).join("") : state.moments.map(cardHtml).join("");
    refreshEdits(); syncBrandRows(); updateMoreBox();
  }

  function cardHtml(m, i) {
      var text = m.title + "\n\n" + m.summary + "\n\n" + m.tags.map(function (t) { return "#" + t; }).join(" ");
      return '<div class="clip-card" data-i="' + i + '">' +
        '<p class="th-kicker">Clip ' + (i + 1) + " · " + mmss(m.start) + " to " + mmss(m.end) + " (" + (m.end - m.start) + " sec)</p>" +
        "<h3>" + esc(m.title) + "</h3><p>" + esc(m.summary) + "</p>" +
        '<p class="clip-tags">' + m.tags.map(function (t) { return "#" + esc(t); }).join(" ") + "</p>" +
        '<label class="th-check"><input type="checkbox" class="clip-vertical"> Crop to vertical (9:16). Leave unticked to keep the original shape</label>' +
        '<label class="th-check"><input type="checkbox" class="clip-captions" checked> Add subtitles (the spoken words on screen)</label>' +
        styleHtml(i) + BRAND_ROWS +
        '<details class="clip-edit"><summary>Trim and edit subtitles</summary><div class="clip-edit-body clip-trim-body"></div></details>' +
        '<div class="th-actions"><button type="button" class="primary-btn clip-make">Make clip</button>' +
        '<button type="button" class="secondary-btn clip-copy" data-text="' + esc(text) + '">Copy title, summary and tags</button></div>' +
        '<p class="message clip-msg" aria-live="polite"></p><div class="clip-out"></div></div>';
  }

  // ---- Trim and subtitle editing (W.F 88): all done on the phone, the server just cuts what it is told ----
  function partsOf(card) { return isReel() ? state.reels[+card.dataset.i].parts : [state.moments[+card.dataset.i]]; }
  function trimRow(which, label, t) {
    return '<div class="clip-trim-row"><span>' + label + " " + mmss(t) + '</span>' +
      '<button type="button" class="secondary-btn clip-nudge" data-which="' + which + '" data-d="-1">-1s</button>' +
      '<button type="button" class="secondary-btn clip-nudge" data-which="' + which + '" data-d="1">+1s</button></div>';
  }
  function editBody(card) {
    var h = "";
    partsOf(card).forEach(function (p, pi) {
      h += '<div class="clip-trim" data-p="' + pi + '"><strong>' + (isReel() ? "Part " + (pi + 1) : "Length") + "</strong>" + trimRow("start", "Starts", p.start) + trimRow("end", "Ends", p.end) + "</div>";
      (p.lines || []).forEach(function (l, li) {
        if (l.end <= p.start || l.start >= p.end) return;
        h += '<div class="clip-line-row"><input type="text" class="clip-line" maxlength="90" data-p="' + pi + '" data-l="' + li + '" value="' + esc(l.text) + '">' +
          '<button type="button" class="secondary-btn clip-line-del" data-p="' + pi + '" data-l="' + li + '" aria-label="Remove this subtitle line">x</button></div>';
      });
    });
    h += '<p class="welcome-description">Fix any wrong word in the subtitles. If you make a clip longer, subtitles for the new seconds are written for you when you make the clip (it takes a little longer).</p>';
    card.querySelector(".clip-trim-body").innerHTML = h;
  }
  function refreshEdits() {
    $("clipsResults").querySelectorAll(".clip-card").forEach(editBody);
  }
  function updateKicker(card) {
    var ps = partsOf(card), total = ps.reduce(function (t, p) { return t + (p.end - p.start); }, 0), k = card.querySelector(".th-kicker");
    if (isReel()) { state.reels[+card.dataset.i].seconds = Math.round(total); k.textContent = "Highlights reel " + (+card.dataset.i + 1) + " · " + ps.length + " parts · " + Math.round(total) + " sec"; }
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

  // Fetch directly: the helper turns video replies into text, which breaks the file
  async function fetchClip(jobId) {
    var sess = await supabaseClient.auth.getSession();
    var token = sess.data && sess.data.session && sess.data.session.access_token;
    if (!token) throw new Error("Please log in again.");
    var r = await fetch(SUPABASE_URL + "/functions/v1/clever-action", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ action: "file", jobId: jobId })
    });
    if (!r.ok) {
      var d = await r.json().catch(function () { return null; });
      throw new Error((d && d.error) || "Could not get the clip (" + r.status + ").");
    }
    return await r.blob();
  }

  // Save or share a finished clip. In the app this goes to the Gallery; in a browser it downloads.
  async function deliverClip(blob, name, share) {
    if (typeof deliver === "function") return await deliver(name, "mp4", blob, share);
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    return "Downloaded.";
  }

  async function make(card) {
    var m = isReel() ? { parts: state.reels[+card.dataset.i].parts } : state.moments[+card.dataset.i], msg = card.querySelector("p.message"), btn = card.querySelector(".clip-make");
    var aid = isReel() ? (state.reels[+card.dataset.i].aid || state.analysisId) : (m.aid || state.analysisId);
    btn.disabled = true;
    try {
      var started = await call({ action: "cut_start", analysisId: aid, url: state.url, upload: state.upload || undefined, owns: true, start: m.start, end: m.end, lines: m.lines, parts: m.parts, orig: (m.parts || [m]).map(function (p) { return { start: p.os, end: p.oe }; }), vertical: card.querySelector(".clip-vertical").checked, captions: card.querySelector(".clip-captions").checked,
        logo: state.brand.logo && card.querySelector(".clip-logo").checked, music: state.brand.music && card.querySelector(".clip-music").checked,
        logoPos: state.brand.pos, logoSize: state.brand.size, musicVol: state.brand.vol, style: styleOf(card) });
      await track(started.jobId, msg, "Starting");
      var res = { data: await fetchClip(started.jobId) };
      var href = URL.createObjectURL(res.data), name = "auctifex-clip-" + (+card.dataset.i + 1) + ".mp4";
            card.querySelector(".clip-out").innerHTML = '<video controls playsinline preload="auto" src="' + href + '#t=0.3"></video>' +
        '<div class="th-actions"><button type="button" class="primary-btn th-btn clip-download">Download clip</button>' +
        '<button type="button" class="secondary-btn clip-share">Share to an app</button>' +
        '<button type="button" class="secondary-btn clip-schedule">Schedule a post</button></div>';
      card._blob = res.data; card._name = name;
      state.cutsBy[aid] = (state.cutsBy[aid] || 0) + 1;
      var left = Math.max(0, MAX_CUTS - state.cutsBy[aid]);
      showMessage(msg, "Your clip is ready." + (left > 0 ? " You can make " + left + " more from this video at no extra cost." : " That was the last free one for this video. Search again to make more."), "success");
      if (window.logWork) window.logWork();
    } catch (e) {
      showMessage(msg, e.message);
    } finally { btn.disabled = false; }
  }

  function info(card) { return (isReel() ? state.reels[+card.dataset.i] : state.moments[+card.dataset.i]) || {}; }
  function captionText(i) { return (i.title || "") + "\n\n" + (i.summary || "") + "\n\n" + (i.tags || []).map(function (t) { return "#" + t; }).join(" "); }

  async function share(card) {
    var msg = card.querySelector("p.message");
    try {
      var note = await deliverClip(card._blob, card._name, true);
      if (note) showMessage(msg, note, "success");
    } catch (e) { showMessage(msg, e.message || "Could not open sharing. Use Download clip instead."); }
  }
  async function download(card) {
    var msg = card.querySelector("p.message");
    try {
      var note = await deliverClip(card._blob, card._name, false);
      if (note) showMessage(msg, note, "success");
    } catch (e) { showMessage(msg, e.message || "Could not save the clip."); }
  }

  // Fills the Scheduled posts form so the caption is ready; the clip itself is downloaded to post
  function schedule(card) {
    var i = info(card);
    go("reminders");
    $("reminderTitle").value = ("Post clip: " + (i.title || "")).slice(0, 200);
    $("reminderNote").value = ((i.summary || "") + "\n\n" + (i.tags || []).map(function (t) { return "#" + t; }).join(" ")).trim();
    toast("Caption added. Pick a time, and download your clip to post it.");
  }

  function helpers() {
    return { call: call, track: track, putFile: putFile, uploadVideo: uploadFile, fetchClip: fetchClip, deliverClip: deliverClip, makeBar: makeBar, esc: esc, brand: function () { return state.brand; }, safeName: safeName };
  }

  function mount() {
    var outer = $("clipsStudio");
    if (outer && outer.dataset.ready) { brandFromUser(); paintBrand(); if (window.PhotoClips) PhotoClips.refresh(); return; }
    if (!outer) return;
    outer.dataset.ready = "1";
    outer.innerHTML =
      '<div id="clipsChoose" class="clip-choose">' +
      '<button type="button" class="clip-choice" data-go="video"><b>Video clips</b><span>Paste or upload a long video. AUCTIFEX finds the best moments and cuts them into short clips.</span></button>' +
      '<button type="button" class="clip-choice" data-go="photo"><b>Photo clips</b><span>Turn your photos into a short video with effects, captions and music.</span></button></div>' +
      '<div id="clipsVideoBox" class="hidden"><button type="button" class="text-link clip-back">← Clips</button><div id="clipsVideoInner"></div></div>' +
      '<div id="clipsPhotoBox" class="hidden"><button type="button" class="text-link clip-back">← Clips</button><div id="clipsPhotoInner"></div></div>' +
      '<div id="clipsShared" class="hidden"></div>';
    var box = $("clipsVideoInner");
    var brandHtml =
      '<details class="clip-edit" id="clipsBrand"><summary>Your logo and music (optional)</summary><div class="clip-edit-body">' +
      '<label for="clipsLogoFile">Logo (png, jpg or webp, up to 3 MB)</label><input id="clipsLogoFile" type="file" accept="image/*">' +
      '<label for="clipsLogoLink">Or paste a link to your logo</label><input id="clipsLogoLink" type="url" placeholder="https://… (Drive, Dropbox or direct link)" autocomplete="off">' +
      '<div class="th-actions"><button type="button" id="clipsLogoLinkSave" class="secondary-btn">Save logo from link</button></div>' +
      '<p id="clipsLogoStatus" class="welcome-description"></p><div class="th-actions"><button type="button" id="clipsLogoRemove" class="secondary-btn hidden">Remove logo</button></div>' +
      '<label for="clipsLogoPos">Logo corner</label><select id="clipsLogoPos"><option value="tl">Top left</option><option value="tr">Top right</option><option value="bl">Bottom left</option><option value="br">Bottom right</option></select>' +
      '<label for="clipsLogoSize">Logo size</label><select id="clipsLogoSize"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select>' +
      '<label for="clipsMusicFile">Music (mp3, m4a, wav, aac or ogg, up to 25 MB)</label><input id="clipsMusicFile" type="file" accept="audio/*">' +
      '<label for="clipsMusicLink">Or paste a link to your music</label><input id="clipsMusicLink" type="url" placeholder="https://… (Drive, Dropbox or direct link)" autocomplete="off">' +
      '<div class="th-actions"><button type="button" id="clipsMusicLinkSave" class="secondary-btn">Save music from link</button></div>' +
      '<p id="clipsMusicStatus" class="welcome-description"></p><div class="th-actions"><button type="button" id="clipsMusicRemove" class="secondary-btn hidden">Remove music</button></div>' +
      '<label for="clipsMusicVol">Music volume</label><select id="clipsMusicVol"><option value="low">Quiet, under the voice</option><option value="medium">Medium</option><option value="high">Loud</option></select>' +
      '<p class="welcome-description">Only use music you own or have permission to use. Songs you do not own can get your post muted or removed by TikTok, Instagram and YouTube.</p>' +
      '</div></details>' ;
    box.innerHTML =
      '<label>Where is your video?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsSrc" value="link" checked hidden>Paste a link</label><label class="th-size"><input type="radio" name="clipsSrc" value="file" hidden>Upload from phone</label></div>' +
      '<div id="clipsFileBox" class="hidden"><label for="clipsFile">Video from your phone</label><input id="clipsFile" type="file" accept="video/*">' +
      '<p class="welcome-description">Up to 500 MB and 60 minutes. Best on Wi-Fi. Your upload is deleted after 7 days.</p></div>' +
      '<div id="clipsLinkBox">' +
      '<label for="clipsUrl">Video link</label>' +
      '<input id="clipsUrl" type="url" placeholder="https://… (Drive, Dropbox, YouTube, TikTok…)" autocomplete="off">' +
      '<p class="welcome-description">Works with Google Drive, Dropbox and direct video links. Make sure the link is public ("anyone with the link"). YouTube, TikTok, Instagram, Facebook and X links also work but are <b>experimental</b> and may be blocked by the site. Videos up to 60 minutes work best, with clear speech such as sermons, podcasts and lectures.</p><p id="clipsSocialNote" class="message hidden">Experimental: this site sometimes blocks downloads. If it fails, use a Google Drive link instead.</p></div>' +
      '<label>What do you want?</label>' +
      '<div class="th-sizes"><label class="th-size on"><input type="radio" name="clipsMode" value="reel" checked hidden>Highlights reel</label><label class="th-size"><input type="radio" name="clipsMode" value="clips" hidden>Separate clips</label></div>' +
      '<p id="clipsModeHelp" class="welcome-description">One short video made from the best parts of your video, joined together.</p>' +
      '<label for="clipsLength" id="clipsLengthLabel">Total length</label>' +
      '<div class="tw len-line" id="clipsLengthLine">' + [[30, "30 sec"], [45, "45 sec"], [60, "1 min"], [75, "1 min 15"], [90, "1 min 30"], [105, "1 min 45"], [120, "2 min"], [150, "2 min 30"], [180, "3 min"]].map(function (x) { return '<button type="button" class="tw-i' + (x[0] === 60 ? " on" : "") + '" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>" +
      '<select id="clipsLength" class="hidden"><option value="30">30 seconds</option><option value="45">45 seconds</option><option value="60" selected>1 minute</option><option value="75">1 minute 15 seconds</option><option value="90">1 minute 30 seconds</option><option value="105">1 minute 45 seconds</option><option value="120">2 minutes</option><option value="150">2 minutes 30 seconds</option><option value="180">3 minutes</option></select>' +
      '<label class="th-check"><input id="clipsOwns" type="checkbox"> I own this video or have permission to use it</label>' +
      '<div id="clipsCountBox" class="hidden"><label for="clipsCount">How many clips?</label><select id="clipsCount"><option value="1">1 clip</option><option value="2">2 clips</option><option value="3" selected>3 clips</option></select></div>' +
      '<button id="clipsFind" class="primary-btn" type="button">Find the best moments · 1 credit per minute of video</button>' +
      '<p id="clipsMessage" class="message" aria-live="polite"></p><div id="clipsSections" class="hidden"></div><div id="clipsResults"></div>' +
      '<div id="clipsMoreBox" class="hidden"><button id="clipsMore" class="secondary-btn" type="button">Find 3 more clips</button><p id="clipsMoreNote" class="welcome-description"></p></div>';
    $("clipsShared").innerHTML = brandHtml;
    function show(which) {
      $("clipsChoose").classList.toggle("hidden", !!which);
      $("clipsVideoBox").classList.toggle("hidden", which !== "video");
      $("clipsPhotoBox").classList.toggle("hidden", which !== "photo");
      $("clipsShared").classList.toggle("hidden", !which);
      if (which === "photo" && window.PhotoClips) PhotoClips.open();
      window.scrollTo(0, 0);
    }
    outer.addEventListener("click", function (e) {
      var go = e.target.closest(".clip-choice");
      if (go) show(go.dataset.go);
      else if (e.target.closest(".clip-back")) show("");
    });
    if (window.PhotoClips) PhotoClips.mount($("clipsPhotoInner"), helpers());
    $("clipsResults").addEventListener("change", function (e) {
      var r = e.target;
      if (r.name && r.name.indexOf("vs_") === 0) {
        var lab = r.closest(".vs-pick").querySelector(".pc-cur");
        if (lab) lab.textContent = r.nextElementSibling.querySelector("b").textContent;
      }
    });
    $("clipsFind").addEventListener("click", find);
    $("clipsLengthLine").addEventListener("click", function (e) {
      var b = e.target.closest(".tw-i"); if (!b) return;
      $("clipsLength").value = b.dataset.v;
      this.querySelectorAll(".tw-i").forEach(function (x) { x.classList.toggle("on", x === b); });
    });
    $("clipsMore").addEventListener("click", findMore);
    $("clipsSections").addEventListener("scroll", vwScroll, true);
    $("clipsSections").addEventListener("toggle", function (e) { if (e.target.open) vwInit(); }, true);
    $("clipsSections").addEventListener("click", function (e) { var it = e.target.closest(".vw-i"); if (it) { var c = it.parentNode; c.scrollTo({ left: Array.prototype.indexOf.call(c.children, it) * VW_STEP, behavior: "smooth" }); } });
    $("clipsSections").addEventListener("click", function (e) { if (e.target.closest(".clip-sec-go")) useSections(); else if (e.target.closest(".clip-own-go")) useOwn(); });
    $("clipsLogoFile").addEventListener("change", function () { brandUpload("logo"); });
    $("clipsMusicFile").addEventListener("change", function () { brandUpload("music"); });
    $("clipsLogoLinkSave").addEventListener("click", function () { brandLink("logo"); });
    $("clipsMusicLinkSave").addEventListener("click", function () { brandLink("music"); });
    $("clipsLogoRemove").addEventListener("click", function () { brandRemove("logo"); });
    $("clipsMusicRemove").addEventListener("click", function () { brandRemove("music"); });
    [["clipsLogoPos", "pos"], ["clipsLogoSize", "size"], ["clipsMusicVol", "vol"]].forEach(function (p) {
      $(p[0]).addEventListener("change", function () { state.brand[p[1]] = $(p[0]).value; saveBrand(); });
    });
    brandFromUser(); paintBrand();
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
        $("clipsLengthLabel").textContent = reel ? "Total length" : "Clip length";
        $("clipsModeHelp").textContent = reel ? "Three different short videos, each made from the best parts of your video joined together. You choose which ones to make." : "Separate clips, each one unbroken piece of the video, aiming for the length you choose. You choose how many (up to 3, one credit charge covers all).";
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
      if (e.target.closest(".clip-download")) download(card);
      if (e.target.closest(".clip-schedule")) schedule(card);
      var cp = e.target.closest(".clip-copy");
      if (cp) copyText(cp.dataset.text).then(function (ok) { toast(ok ? "Copied" : "Could not copy"); });
    });
  }

  setTimeout(function () { var p = document.getElementById("clipsPanel"); if (p && !p.classList.contains("hidden")) mount(); }, 0);
  return { mount: mount };
})();
