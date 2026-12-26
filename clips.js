// AUCTIFEX Clips (W.F 79): paste a video link, get the best moments, make clips.
// Uses app.js helpers: $, supabaseClient, showMessage, copyText, toast, go.
window.Clips = (function () {
  var state = { url: "", moments: [], maxSeconds: 60, busy: false };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

  async function failText(error) {
    var d = await (error && error.context && error.context.json ? error.context.json().catch(function () { return null; }) : null);
    return (d && d.error) || (error && error.message) || "Something went wrong.";
  }

  async function find() {
    if (state.busy) return;
    var msg = $("clipsMessage");
    var url = $("clipsUrl").value.trim();
    if (!/^https:\/\//i.test(url)) return showMessage(msg, "Paste a full link that starts with https://");
    if (!$("clipsOwns").checked) return showMessage(msg, "Please confirm you have the right to use this video.");
    state.busy = true; state.url = url;
    state.maxSeconds = +$("clipsLength").value;
    $("clipsFind").disabled = true;
    $("clipsResults").innerHTML = "";
    showMessage(msg, "Listening to your video. This can take a few minutes, so please keep this page open...", "success");
    try {
      var res = await supabaseClient.functions.invoke("clever-action", {
        body: { url: url, owns: true, count: 3, maxSeconds: state.maxSeconds }
      });
      if (res.error) throw new Error(await failText(res.error));
      if (!res.data || !res.data.success) throw new Error((res.data && res.data.error) || "Could not look at this video.");
      state.moments = res.data.moments;
      showMessage(msg, "Found " + state.moments.length + " clip" + (state.moments.length === 1 ? "" : "s") + " in your " + res.data.minutes + "-minute video. " + res.data.cost + " credit" + (res.data.cost === 1 ? "" : "s") + " used.", "success");
      render();
      if (typeof loadProfile === "function") loadProfile();
    } catch (e) {
      showMessage(msg, e.message);
    } finally {
      state.busy = false; $("clipsFind").disabled = false;
    }
  }

  function render() {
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
    var m = state.moments[+card.dataset.i], msg = card.querySelector(".clip-msg"), btn = card.querySelector(".clip-make");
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
        body: JSON.stringify({ action: "cut", url: state.url, owns: true, start: m.start, end: m.end, vertical: card.querySelector(".clip-vertical").checked })
      });
      if (!r.ok) {
        var d = await r.json().catch(function () { return null; });
        throw new Error((d && d.error) || "Could not make the clip (" + r.status + ").");
      }
      var res = { data: await r.blob() };
      var href = URL.createObjectURL(res.data);
      card.querySelector(".clip-out").innerHTML = '<video controls playsinline src="' + href + '"></video>' +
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
      '<label for="clipsLength">Longest clip</label>' +
      '<select id="clipsLength"><option value="30">30 seconds</option><option value="60" selected>1 minute</option><option value="120">2 minutes</option><option value="180">3 minutes</option></select>' +
      '<label class="th-check"><input id="clipsOwns" type="checkbox"> I own this video or have permission to use it</label>' +
      '<button id="clipsFind" class="primary-btn" type="button">Find the best moments · 1 credit per minute of video</button>' +
      '<p id="clipsMessage" class="message" aria-live="polite"></p><div id="clipsResults"></div>';
    $("clipsFind").addEventListener("click", find);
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
