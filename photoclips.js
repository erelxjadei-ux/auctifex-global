// AUCTIFEX Photo clips (W.F 110 to 113): turn photos (and short videos) into a styled clip.
// Uses helpers from clips.js and globals from app.js: $, showMessage, toast, go, currentBusiness, currentUser.
window.PhotoClips = (function () {
  var MAX_ITEMS = 20, MAX_SECONDS = 65, CLOSING = 3.5, SHRINK = 1280, MIN_SEC = 0.5;
  var M = window.FXMENU || { looks: [], transitions: [], motions: [], effects: [], openings: [], endings: [], captionStyles: [], captionAnims: [], frames: [], counters: [], collages: [], speeds: [], captionPos: [], sizes: [] };
  var ALIAS = { fadeblack: "dipblack", zoomin: "zoomblur", pastel: "dream", bright: "fresh", cool: "cinematic", noir: "bw" };
  var H = null, root = null;
  var st = { tpl: "", items: [], seq: 0, ai: null, voice: null, rec: null, busy: false, results: [] };

  // Templates are formats, like CapCut's: a number of photos, a length, a pace, a look and text. Everything stays editable.
  // hints = what goes in each slot; caps = starting captions (empty = none).
  var TEMPLATES = {
    quick: { name: "Quick cuts", group: "TikTok, Reels and Shorts", size: "vertical", n: 8, seconds: 1.5, look: "vivid", strength: "normal", transition: "whip", motion: "handheld", effect: "rgbsplit", opening: "flash", anim: "pop", captionStyle: "loud", captionPos: "middle", title: "Watch this", closing: "Follow for more", showClosing: true,
      summary: "Fast, punchy cuts with a hook title. Made for people who scroll quickly.",
      desc: "Fast, energetic quick cuts with a strong hook for TikTok and Reels.", hints: ["Your best shot (the hook)"], caps: [] },
    dump: { name: "Photo dump", group: "TikTok, Reels and Shorts", size: "vertical", n: 10, seconds: 2, look: "polaroid", strength: "normal", transition: "cut", motion: "none", frame: "polaroid", anim: "fade", captionStyle: "clean", captionPos: "bottom", title: "", closing: "", showClosing: false,
      summary: "A relaxed, real-life mix of photos with a retro film look and no text.",
      desc: "A casual, authentic photo dump with a retro film feel.", hints: [], caps: [] },
    top5: { name: "Top 5 countdown", group: "TikTok, Reels and Shorts", size: "vertical", n: 5, seconds: 4, look: "fresh", strength: "normal", transition: "flash", motion: "zoomin", anim: "pop", counter: "number", captionStyle: "loud", captionPos: "middle", title: "Top 5", closing: "Follow for more lists", showClosing: true,
      summary: "Counts down from 5 to 1 with big numbers on each photo. Number 1 is your best.",
      desc: "A top 5 countdown list, from number 5 to the best one at number 1.", hints: ["Number 5", "Number 4", "Number 3", "Number 2", "Number 1 (the best)"], caps: ["5", "4", "3", "2", "1"] },
    ba: { name: "Before and after", group: "TikTok, Reels and Shorts", size: "vertical", n: 4, seconds: 2.5, look: "vivid", strength: "normal", transition: "wipe", motion: "zoomin", collage: "ba", anim: "slide", captionStyle: "boxed", captionPos: "bottom", title: "", closing: "Book yours today", showClosing: true,
      summary: "Shows a change: the first photos are before, the last are after. Best for makeovers and repairs.",
      desc: "A before and after transformation. The first photos show before, the last show after.", hints: ["Before", "Before (another angle)", "After", "After (another angle)"], caps: ["Before", "Before", "After", "After"] },
    steps: { name: "Step by step", group: "TikTok, Reels and Shorts", size: "vertical", n: 4, seconds: 4, look: "fresh", strength: "light", transition: "slideleft", motion: "zoomin", captionStyle: "clean", captionPos: "bottom", title: "How it works", closing: "Get started today", showClosing: true,
      summary: "Teaches or explains in steps. Each photo is one step with a number.",
      desc: "A simple how-it-works guide, one clear step per photo.", hints: ["Step 1", "Step 2", "Step 3", "The result"], caps: ["Step 1", "Step 2", "Step 3", "Done!"] },
    promo: { name: "Product promo", group: "TikTok, Reels and Shorts", size: "vertical", n: 5, seconds: 3, look: "fresh", strength: "normal", transition: "zoomblur", motion: "zoomin", captionStyle: "loud", captionPos: "bottom", title: "", closing: "DM or call to order", showClosing: true,
      summary: "Sells a product: a hook, close-ups, the price and a clear call to order.",
      desc: "A product promo that shows the product, its best features, the price and a call to order.", hints: ["The product (the hook)", "A close-up", "In use", "Happy customer or result", "Price or offer"], caps: ["New arrival", "Best quality", "", "", "Order today"] },
    cinema: { name: "Cinematic story", group: "TikTok, Reels and Shorts", size: "vertical", n: 6, seconds: 4, look: "cinematic", strength: "normal", transition: "dipblack", motion: "zoomout", effect: "bars", opening: "fadeblack", ending: "fadeblack", anim: "type", captionStyle: "elegant", captionPos: "bottom", title: "Our story", closing: "", showClosing: true,
      summary: "Slow, moody and emotional, like a short film. Good for brand stories and recaps.",
      desc: "A slow, cinematic short story told in photos with a moody film look.", hints: ["Opening scene", "", "", "", "", "Final moment"], caps: [] },
    bday: { name: "Birthday", group: "Occasions", size: "vertical", n: 8, seconds: 2.5, look: "vivid", strength: "normal", transition: "mix", motion: "auto", effect: "flicker", opening: "flash", anim: "pop", captionStyle: "bold", captionPos: "bottom", title: "Happy Birthday", closing: "Cheers to another year", showClosing: true,
      summary: "Colourful and joyful. A happy birthday message to share with friends and family.",
      desc: "A fun, joyful birthday celebration.", hints: ["The birthday person"], caps: [] },
    wedding: { name: "Wedding or love story", group: "Occasions", size: "vertical", n: 8, seconds: 3.5, look: "dream", strength: "normal", transition: "glowfade", motion: "drift", effect: "glow", captionStyle: "elegant", captionPos: "bottom", title: "Our love story", closing: "Forever starts here", showClosing: true,
      summary: "Soft, dreamy and romantic with slow dissolves. For weddings, engagements and couples.",
      desc: "A romantic wedding or love story, soft and emotional.", hints: ["First meeting or first photo"], caps: [] },
    event: { name: "Event recap", group: "Occasions", size: "vertical", n: 10, seconds: 2.5, look: "cinematic", strength: "normal", transition: "mix", motion: "auto", captionStyle: "bold", captionPos: "bottom", title: "Event recap", closing: "See you next time", showClosing: true,
      summary: "Highlights from an event with quick mixed cuts. Put the date and place on the first photo.",
      desc: "A lively recap of an event with the best moments.", hints: ["Date and place"], caps: [] },
    feed: { name: "Feed post (square)", group: "Other sizes", size: "square", n: 6, seconds: 3, look: "fresh", strength: "light", transition: "fade", motion: "zoomin", captionStyle: "clean", captionPos: "bottom", title: "", closing: "Follow us for more", showClosing: true,
      summary: "A calm square video for Instagram and Facebook feeds.",
      desc: "A calm, clean square post for the Instagram or Facebook feed.", hints: [], caps: [] },
    yt: { name: "YouTube slideshow (wide)", group: "Other sizes", size: "wide", n: 10, seconds: 4, look: "matte", strength: "light", transition: "dissolve", motion: "drift", captionStyle: "clean", captionPos: "bottom", title: "", closing: "Subscribe for more", showClosing: true,
      summary: "A slower wide video for YouTube, with a title and an end card.",
      desc: "A slower, wide slideshow for YouTube with a clear title.", hints: [], caps: [] }
  };
  var SIZE_NAME = { vertical: "vertical", square: "square", wide: "wide" };
  function tplMeta(t) { return t.n + " photos · about " + Math.round(t.n * t.seconds + (t.showClosing ? CLOSING : 0)) + " seconds · " + SIZE_NAME[t.size]; }
  function templatePicker() {
    var groups = [], by = {};
    Object.keys(TEMPLATES).forEach(function (k) { var g = TEMPLATES[k].group; if (!by[g]) { by[g] = []; groups.push(g); } by[g].push(k); });
    var rows = '<label class="pc-opt"><input type="radio" name="pc_tpl" value="" checked><span><b>No template</b><small>Set everything yourself.</small></span></label>';
    groups.forEach(function (g) {
      rows += '<p class="pc-group">' + esc(g) + '</p>';
      by[g].forEach(function (k) {
        var t = TEMPLATES[k];
        rows += '<label class="pc-opt"><input type="radio" name="pc_tpl" value="' + k + '"><span><b>' + esc(t.name) + '</b><small>' + esc(tplMeta(t)) + '</small><small>' + esc(t.summary) + '</small></span></label>';
      });
    });
    return '<details class="clip-edit pc-pick" data-pick="tpl"><summary>Template: <b class="pc-cur">No template</b></summary><div class="clip-edit-body pc-list">' + rows + '</div></details>';
  }

  function esc(s) { return H.esc(s); }
  function $r(sel) { return root.querySelector(sel); }
  function msg() { return $r("#pcMsg"); }
  function fnote(text, type) { showMessage($r("#pcFileNote"), text, type || "error"); }
  function say(text, type) {
    var m = msg(); showMessage(m, text, type || "error");
    if (text && m && m.scrollIntoView) { try { m.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { m.scrollIntoView(); } }
  }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return list[0]; }

  // A list of choices with a one-line description under each name
  function picker(name, title, list, current) {
    var cur = byId(list, current);
    return '<details class="clip-edit pc-pick" data-pick="' + name + '"><summary>' + esc(title) + ': <b class="pc-cur">' + esc(cur.name) + '</b></summary><div class="clip-edit-body pc-list">' +
      list.map(function (x, k) {
        var head = x.group && (k === 0 || list[k - 1].group !== x.group) ? '<p class="pc-group">' + esc(x.group) + '</p>' : "";
        return head + '<label class="pc-opt"><input type="radio" name="pc_' + name + '" value="' + x.id + '"' + (x.id === current ? " checked" : "") + '><span><b>' + esc(x.name) + '</b><small>' + esc(x.desc) + '</small></span></label>';
      }).join("") + '</div></details>';
  }
  function val(name) { var r = $r('input[name="pc_' + name + '"]:checked'); return r ? r.value : ""; }
  function lists() { return { look: M.looks, transition: M.transitions, motion: M.motions, effect: M.effects, opening: M.openings, ending: M.endings, cstyle: M.captionStyles, anim: M.captionAnims, frame: M.frames, counter: M.counters, collage: M.collages, speed: M.speeds }; }
  function setPick(name, id) {
    id = ALIAS[id] || id;
    var r = $r('input[name="pc_' + name + '"][value="' + id + '"]');
    if (!r) return;
    r.checked = true;
    var c = $r('[data-pick="' + name + '"] .pc-cur');
    if (c) c.textContent = byId(lists()[name], id).name;
  }

  function mount(box, helpers) {
    H = helpers; root = box;
    var biz = (typeof currentBusiness !== "undefined" && currentBusiness) || {};
    root.innerHTML =
      '<p class="welcome-description">Pick up to 20 photos. AUCTIFEX shrinks them on your phone, then makes a short video with effects, captions and music.</p>' +
      '<div id="pcDraftBox" class="hidden"><button type="button" class="secondary-btn pc-draft">Continue my last draft</button></div>' +
      '<label for="pcFiles">1. Your photos (and short videos)</label>' +
      '<input id="pcFiles" type="file" accept="image/*,video/*" multiple>' +
      '<p id="pcFileNote" class="message" aria-live="polite"></p>' +
      '<div class="pc-linkrow"><input id="pcLink" type="url" placeholder="Or paste a photo link (https)" autocomplete="off"><button type="button" id="pcLinkAdd" class="secondary-btn">Add link</button></div>' +
      '<p class="welcome-description">Links must be public and go straight to the photo. Google Drive and Dropbox share links work.</p>' +
      '<div id="pcItems" class="pc-items"></div>' +
      '<div class="th-actions"><button type="button" id="pcArrange" class="secondary-btn">Auto arrange photos</button></div>' +
      '<p class="welcome-description">Auto arrange is free. It puts your strongest photo first, the next best last, and the rest in a smooth flow of colour. Let AI plan it (below) arranges them to fit your story.</p>' +
      '<label>2. Pick a template (optional)</label>' +
      templatePicker() +
      '<p id="pcTplNote" class="welcome-description hidden"></p>' +
      '<label for="pcDesc">Describe the clip you want (optional)</label>' +
      '<textarea id="pcDesc" rows="3" maxlength="600" placeholder="Example: A calm, warm video for my bakery showing our fresh bread, ending with an order call."></textarea>' +
      '<div class="th-actions"><button type="button" id="pcAI" class="secondary-btn">Let AI plan it · +1 credit</button></div>' +
      '<p id="pcAINote" class="welcome-description">AI looks at your photos and your description, puts them in order, writes short captions and picks a style. You can change anything. It only uses the styles in the menus below.</p>' +
      '<label>3. Style</label>' +
      picker("look", "Look", M.looks, "fresh") +
      '<label for="pcStrength">Look strength</label><select id="pcStrength"><option value="light">Light</option><option value="normal" selected>Normal</option><option value="strong">Strong</option></select>' +
      picker("transition", "Transition between photos", M.transitions, "fade") +
      '<p class="welcome-description">You can also pick a different transition for each photo in the list above.</p>' +
      picker("opening", "Opening (first moment)", M.openings, "fadeblack") +
      picker("ending", "Ending (last moment)", M.endings, "fadeblack") +
      picker("motion", "Camera movement and beat", M.motions, "zoomin") +
      picker("effect", "Extra effect", M.effects, "none") +
      picker("speed", "Cut speed", M.speeds, "normal") +
      '<label>Seconds on each photo <b id="pcSecShow" class="pc-sec-show"></b></label><input id="pcSeconds" type="hidden" value="3">' + timeStrip("all", 3) +
      '<p class="welcome-description">Scroll sideways or tap a time. You can also set a different time for each photo in the list above.</p>' +
      '<label>Photo fit</label><div class="th-sizes"><label class="th-size on"><input type="radio" name="pc_fit" value="fill" checked hidden>Fill the screen</label><label class="th-size"><input type="radio" name="pc_fit" value="fit" hidden>Fit (blurred background)</label></div>' +
      picker("frame", "Frame", M.frames, "none") +
      picker("collage", "Collage", M.collages, "none") +
      picker("counter", "Counter", M.counters, "none") +
      '<label>4. Text</label>' +
      '<input id="pcTitle" type="text" maxlength="70" placeholder="Opening title (optional)" autocomplete="off">' +
      picker("cstyle", "Caption style", M.captionStyles, "bold") +
      picker("anim", "Text animation", M.captionAnims, "fade") +
      '<label for="pcCapPos">Caption position</label><select id="pcCapPos"><option value="bottom">Bottom</option><option value="middle">Middle</option><option value="top">Top</option></select>' +
      '<input id="pcTagText" type="text" maxlength="22" placeholder="Corner tag, e.g. NEW or a price (optional)" autocomplete="off">' +
      '<label for="pcTagPos">Corner tag position</label><select id="pcTagPos"><option value="tr">Top right</option><option value="tl">Top left</option><option value="br">Bottom right</option><option value="bl">Bottom left</option></select>' +
      '<label class="th-check"><input id="pcClosing" type="checkbox" checked> Add a closing card (about 3.5 seconds)</label>' +
      '<div id="pcClosingBox"><input id="pcCName" type="text" maxlength="60" placeholder="Business name" value="' + esc(biz.name || "") + '" autocomplete="off">' +
      '<input id="pcCLine" type="text" maxlength="80" placeholder="Call to action, e.g. Order today" autocomplete="off">' +
      '<input id="pcCContact" type="text" maxlength="80" placeholder="Phone, website or handle" value="' + esc(String(biz.contact || "").split("\n")[0].slice(0, 80)) + '" autocomplete="off"></div>' +
      '<label>5. Sound and logo</label>' +
      '<label class="th-check pc-brand-music hidden"><input id="pcMusic" type="checkbox" checked> Add my saved music</label>' +
      '<label class="th-check pc-brand-logo hidden"><input id="pcLogo" type="checkbox" checked> Add my saved logo</label>' +
      '<label class="th-check"><input id="pcMusicStart" type="checkbox"> Start the music from the beginning (otherwise the best part is used when it is longer than the clip)</label>' +
      '<label class="th-check"><input id="pcSounds" type="checkbox"> Add a whoosh or hit sound on each cut</label>' +
      '<p class="welcome-description pc-brand-none hidden">Save a logo or music under "Your logo and music" further down.</p>' +
      '<details class="clip-edit"><summary>Record a voiceover (optional)</summary><div class="clip-edit-body">' +
      '<div class="th-actions"><button type="button" id="pcRec" class="secondary-btn">Start recording</button><button type="button" id="pcRecClear" class="secondary-btn hidden">Remove recording</button></div>' +
      '<p id="pcRecStatus" class="welcome-description">Up to 60 seconds. Your music will play quietly under your voice.</p>' +
      '<audio id="pcRecAudio" controls class="hidden"></audio>' +
      '<div class="th-actions"><button type="button" id="pcMatch" class="secondary-btn hidden">Match photos to my voice</button></div></div></details>' +
      '<label>6. Size</label>' +
      '<label class="th-check"><input class="pc-size" type="checkbox" value="vertical" checked> Vertical 9:16 (TikTok, Reels, Status)</label>' +
      '<label class="th-check"><input class="pc-size" type="checkbox" value="square"> Square 1:1 (Instagram, Facebook)</label>' +
      '<label class="th-check"><input class="pc-size" type="checkbox" value="wide"> Wide 16:9 (YouTube)</label>' +
      '<label class="th-check"><input class="pc-size" type="checkbox" value="original"> Keep original size (same shape as your first photo)</label>' +
      '<label class="th-check"><input id="pcOwns" type="checkbox"> I own these photos or have permission to use them</label>' +
      '<p id="pcMsg" class="message" aria-live="polite"></p>' +
      '<button id="pcMake" class="primary-btn" type="button">Make my clip</button>' +
      '<p id="pcCost" class="welcome-description"></p>' +
      '<div id="pcResults"></div>';
    wire();
    refresh();
    updateAll();
  }

  function wire() {
    $r("#pcFiles").addEventListener("click", function (e) {
      if (st.items.length >= MAX_ITEMS) { e.preventDefault(); fnote("You already have " + MAX_ITEMS + " photos. Remove one to add another."); }
    });
    $r("#pcFiles").addEventListener("change", addFiles);
    $r("#pcFiles").addEventListener("input", function () { if (this.files && this.files.length) addFiles(); });
    $r("#pcLinkAdd").addEventListener("click", addLink);
    $r("#pcItems").addEventListener("click", function (e) {
      var sm = e.target.closest("summary");
      if (sm && sm.parentNode.classList.contains("pc-tpick")) fillTransList(sm.parentNode);
    });
    $r("#pcItems").addEventListener("click", itemClick);
    $r("#pcArrange").addEventListener("click", autoArrange);
    $r("#pcItems").addEventListener("input", function (e) {
      var inp = e.target.closest(".pc-cap");
      if (inp) { var it = find(+inp.dataset.id); if (it) it.caption = inp.value; }
    });
    root.addEventListener("change", function (e) {
      var r = e.target;
      if (r.name && r.name.indexOf("pc_") === 0) {
        var n = r.name.slice(3);
        if (n === "tpl") { var cur = $r('[data-pick="tpl"] .pc-cur'); if (cur) cur.textContent = r.value ? TEMPLATES[r.value].name : "No template"; applyTemplate(r.value); }
        else if (n === "fit") root.querySelectorAll('input[name="pc_fit"]').forEach(function (x) { x.parentNode.classList.toggle("on", x.checked); });
        else { var list = lists()[n]; if (list) { var c = $r('[data-pick="' + n + '"] .pc-cur'); if (c) c.textContent = byId(list, r.value).name; }
          if (n === "speed") { var sp = byId(M.speeds, r.value); if (sp && sp.seconds) $r("#pcSeconds").value = sp.seconds; } }
      }
      if (r.name && r.name.indexOf("pc_t_") === 0) {
        var ti = find(+r.name.slice(5)); if (ti) ti.transition = r.value;
        var tc = r.closest(".pc-tpick"); if (tc) { tc.querySelector(".pc-cur").textContent = r.value ? transName(r.value) : "Same as default"; tc.open = false; }
        return;
      }
      if (r.id === "pcClosing") $r("#pcClosingBox").classList.toggle("hidden", !r.checked);
      updateAll();
    });
    initTimes();
    $r("#pcAI").addEventListener("click", askAI);
    $r("#pcMake").addEventListener("click", makeAll);
    $r("#pcRec").addEventListener("click", toggleRec);
    $r("#pcRecClear").addEventListener("click", clearVoice);
    $r("#pcMatch").addEventListener("click", matchVoice);
    $r("#pcResults").addEventListener("click", resultClick);
    var d = $r(".pc-draft"); if (d) d.addEventListener("click", loadDraft);
  }

  // Called each time the Photo clips screen is opened
  function open() { refresh(); }
  function refresh() {
    if (!root) return;
    root.querySelectorAll(".tw").forEach(function (tw) { var on = tw.querySelector(".tw-i.on"); if (on) twCenter(tw, on, false); });
    var b = H.brand();
    root.querySelectorAll(".pc-brand-music").forEach(function (e) { e.classList.toggle("hidden", !b.music); });
    root.querySelectorAll(".pc-brand-logo").forEach(function (e) { e.classList.toggle("hidden", !b.logo); });
    $r(".pc-brand-none").classList.toggle("hidden", !!(b.logo || b.music));
    $r("#pcDraftBox").classList.toggle("hidden", !draftInfo());
  }

  function fillCaptions(overwrite) {
    var t = st.tpl && TEMPLATES[st.tpl];
    if (!t) return;
    st.items.forEach(function (it, i) { if (t.caps[i] && (overwrite || !it.caption)) it.caption = t.caps[i]; });
  }
  function applyTemplate(k) {
    var t = TEMPLATES[k];
    st.tpl = t ? k : "";
    if (!t) { paintItems(); updateAll(); return; }
    setPick("look", t.look); setPick("transition", t.transition); setPick("motion", t.motion); setPick("cstyle", t.captionStyle);
    setPick("effect", t.effect || "none"); setPick("opening", t.opening || "fadeblack"); setPick("ending", t.ending || "fadeblack"); setPick("anim", t.anim || "fade");
    setPick("frame", t.frame || "none"); setPick("collage", t.collage || "none"); setPick("counter", t.counter || "none"); setPick("speed", "normal");
    st.items.forEach(function (it) { it.transition = ""; });
    $r("#pcStrength").value = t.strength; $r("#pcCapPos").value = t.captionPos; $r("#pcSeconds").value = t.seconds;
    $r("#pcDesc").value = t.desc; $r("#pcTitle").value = t.title; $r("#pcCLine").value = t.closing;
    $r("#pcClosing").checked = t.showClosing; $r("#pcClosingBox").classList.toggle("hidden", !t.showClosing);
    root.querySelectorAll(".pc-size").forEach(function (c) { c.checked = c.value === t.size; });
    var fill = $r('input[name="pc_fit"][value="fill"]'); if (fill) { fill.checked = true; fill.dispatchEvent(new Event("change", { bubbles: true })); }
    fillCaptions(true); st.ai = null;
    paintItems(); updateAll();
    toast(t.name + " applied. You can still change anything.");
  }

  // ---- Photos: shrink on the phone first so uploads are small and quick ----
  function find(id) { for (var i = 0; i < st.items.length; i++) if (st.items[i].id === id) return st.items[i]; return null; }

  // Each way of opening a photo gets a time limit, because some phones never answer
  function within(ms, promise) {
    return new Promise(function (ok, bad) {
      var t = setTimeout(function () { bad(new Error("Opening the photo took too long.")); }, ms);
      promise.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); bad(e); });
    });
  }
  function openImage(file) {
    return new Promise(function (ok, bad) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () { URL.revokeObjectURL(u); ok(img); };
      img.onerror = function () { URL.revokeObjectURL(u); bad(new Error("This photo could not be opened.")); };
      img.src = u;
    });
  }
  async function shrink(file) {
    var bmp;
    try { bmp = await within(25000, openImage(file)); }
    catch (e) { bmp = await within(25000, createImageBitmap(file)); }
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight, k = Math.min(1, SHRINK / Math.max(w, h));
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); // flat colour behind see-through png photos
    g.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return await within(8000, new Promise(function (ok, bad) { c.toBlob(function (b) { b ? ok(b) : bad(new Error("This photo could not be prepared.")); }, "image/jpeg", 0.86); }));
  }

  var adding = false, lastRun = 0;
  async function addFiles() {
    if (adding) return;
    adding = true;
    try { await addFilesNow(); } finally { adding = false; lastRun = Date.now(); try { $r("#pcFiles").value = ""; } catch (e) { /* ignore */ } }
  }
  async function addFilesNow() {
    var input = $r("#pcFiles"), files = Array.prototype.slice.call(input.files || []);
    // Do not clear the picker yet: on iPhones the chosen files can stop being readable once it is cleared. It is cleared when we are done.
    if (!files.length) {
      // Some phones fire the event twice; the second one is empty. Ignore it when photos are already in.
      if (st.items.length >= MAX_ITEMS) { fnote("You already have " + MAX_ITEMS + " photos. Remove one to add another."); return; }
      if (st.items.length || Date.now() - lastRun < 8000) return;
      fnote("No file was received from your phone. Try again, or paste a photo link instead."); return;
    }
    fnote("Your phone sent " + files.length + " file" + (files.length === 1 ? "" : "s") + ". Adding…", "success");
    if (st.items.length + files.length > MAX_ITEMS) { fnote("You can add up to " + MAX_ITEMS + " photos or videos."); files = files.slice(0, Math.max(0, MAX_ITEMS - st.items.length)); }
    var added = 0, failed = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i], isVideo = /^video\//.test(f.type) || /\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name || "");
      fnote("Adding " + (i + 1) + " of " + files.length + "…", "success");
      try {
        if (isVideo) {
          if (f.size > 130 * 1024 * 1024) { fnote("A video can be at most 130 MB in a photo clip."); failed++; continue; }
          st.items.push({ id: ++st.seq, type: "video", file: f, preview: URL.createObjectURL(f), caption: "", time: f.lastModified || 0 });
        } else {
          var blob;
          try { blob = await shrink(f); }
          catch (e) {
            // Could not shrink on this phone: send the original if it is small enough
            if (f.size > 10 * 1024 * 1024) throw e;
            blob = f;
          }
          st.items.push({ id: ++st.seq, type: "photo", blob: blob, preview: URL.createObjectURL(blob), caption: "", time: f.lastModified || 0 });
        }
        added++;
        st.ai = null; fillCaptions(false); paintItems(); updateAll();
      } catch (e) { failed++; fnote((e && e.message) || "That file could not be added."); }
    }
    if (added && !failed) fnote(added + " added.", "success");
    else if (added && failed) fnote(added + " added, " + failed + " could not be added.");
    else if (!failed) fnote("");
  }

  // A photo from a link: the server fetches and shrinks it
  async function addLink() {
    var box = $r("#pcLink"), url = box.value.trim();
    if (!requireLogin("Log in to use Photo clips.", "clips")) return;
    if (!url) return fnote("Paste a link to a photo first.");
    if (st.items.length >= MAX_ITEMS) return fnote("You can add up to " + MAX_ITEMS + " photos or videos.");
    var btn = $r("#pcLinkAdd");
    btn.disabled = true; fnote("Fetching the photo…", "success");
    try {
      var d = await H.call({ action: "photo_link", url: url });
      st.items.push({ id: ++st.seq, type: "photo", key: d.key, preview: d.url, caption: "" });
      box.value = ""; st.ai = null; paintItems(); updateAll(); fnote("Photo added.", "success");
    } catch (e) { fnote(e.message || "Could not add that link."); }
    finally { btn.disabled = false; }
  }

  function slotHint(i) {
    var t = st.tpl && TEMPLATES[st.tpl];
    var h = t && t.hints[i];
    return h ? "Photo " + (i + 1) + ": " + h : "Caption (optional)";
  }
  // The per-photo transition uses the same list style as the main pickers. The long list is only built when it is opened.
  function transName(id) { for (var i = 0; i < M.transitions.length; i++) if (M.transitions[i].id === id) return M.transitions[i].name; return "Same as default"; }
  // ---- Scrollable time strip (replaces typing a number) ----
  var TIMES = []; for (var tt = 0.5; tt <= 8; tt += 0.5) TIMES.push(tt);
  function tlabel(v) { return (v % 1 ? v.toFixed(1) : String(v)) + "s"; }
  function timeStrip(kind, cur, id) {
    var items = (kind === "item" ? '<button type="button" class="tw-i' + (!cur ? " on" : "") + '" data-v="">Auto</button>' : "") +
      TIMES.map(function (v) { return '<button type="button" class="tw-i' + (cur === v ? " on" : "") + '" data-v="' + v + '">' + tlabel(v) + '</button>'; }).join("");
    return '<div class="tw" data-kind="' + kind + '"' + (id ? ' data-id="' + id + '"' : "") + ' role="listbox" aria-label="Seconds">' + items + '</div>';
  }
  function twCenter(tw, btn, smooth) {
    tw._prog = true; clearTimeout(tw._pt);
    tw.scrollTo({ left: btn.offsetLeft - (tw.clientWidth - btn.offsetWidth) / 2, behavior: smooth ? "smooth" : "auto" });
    tw._pt = setTimeout(function () { tw._prog = false; }, smooth ? 450 : 120);
  }
  function twMark(tw, btn) { tw.querySelectorAll(".tw-i").forEach(function (b) { b.classList.toggle("on", b === btn); }); }
  function twApply(tw, v) {
    if (tw.dataset.kind === "all") { setSecValue(v); updateAll(); }
    else { var it = find(+tw.dataset.id); if (it) it.seconds = v || undefined; updateAll(); }
  }
  function twPick(tw, btn, smooth) {
    if (btn.classList.contains("on") && !smooth) return;
    twMark(tw, btn); twCenter(tw, btn, smooth);
    twApply(tw, btn.dataset.v === "" ? 0 : parseFloat(btn.dataset.v));
  }
  function twSync(tw, v) {
    var btns = tw.querySelectorAll(".tw-i"), best = null, bd = Infinity;
    if (!v && tw.dataset.kind === "item") best = btns[0];
    else btns.forEach(function (b) { if (b.dataset.v === "") return; var d = Math.abs(parseFloat(b.dataset.v) - v); if (d < bd) { bd = d; best = b; } });
    if (best) { twMark(tw, best); twCenter(tw, best, false); }
  }
  function setSecValue(v) {
    var el = $r("#pcSeconds"); if (!el) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
    var sh = $r("#pcSecShow"); if (sh) sh.textContent = tlabel(parseFloat(v) || 3);
  }
  function initTimes() {
    var el = $r("#pcSeconds"); if (!el || el._tw) return; el._tw = true;
    var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    Object.defineProperty(el, "value", { configurable: true,
      get: function () { return desc.get.call(el); },
      set: function (v) { desc.set.call(el, v); var sh = $r("#pcSecShow"); if (sh) sh.textContent = tlabel(parseFloat(v) || 3); var tw = root.querySelector('.tw[data-kind="all"]'); if (tw) twSync(tw, parseFloat(v) || 3); } });
    el.value = el.value;
    root.addEventListener("click", function (e) { var b = e.target.closest(".tw-i"); if (b) twPick(b.parentNode, b, true); });
    root.addEventListener("scroll", function (e) {
      var tw = e.target; if (!tw.classList || !tw.classList.contains("tw") || tw._prog) return;
      clearTimeout(tw._st);
      tw._st = setTimeout(function () {
        var mid = tw.scrollLeft + tw.clientWidth / 2, best = null, bd = Infinity;
        tw.querySelectorAll(".tw-i").forEach(function (b) { var d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = b; } });
        if (best && !best.classList.contains("on")) { twMark(tw, best); twApply(tw, best.dataset.v === "" ? 0 : parseFloat(best.dataset.v)); }
      }, 120);
    }, true);
  }
  function transSelect(it) {
    return '<details class="clip-edit pc-pick pc-tpick" data-item="' + it.id + '"><summary>Into this photo: <b class="pc-cur">' + esc(it.transition ? transName(it.transition) : "Same as default") + '</b></summary><div class="clip-edit-body pc-list"></div></details>';
  }
  function fillTransList(det) {
    var box = det.querySelector(".pc-list");
    if (!box || box.firstChild) return;
    var it = find(+det.dataset.item), cur = it && it.transition || "", name = "pc_t_" + det.dataset.item;
    var rows = '<label class="pc-opt"><input type="radio" name="' + name + '" value=""' + (cur ? "" : " checked") + '><span><b>Same as default</b><small>Use the transition chosen in the Style section.</small></span></label>';
    M.transitions.forEach(function (x, k) {
      if (x.id === "mix") return;
      if (x.group && (k === 0 || M.transitions[k - 1].group !== x.group)) rows += '<p class="pc-group">' + esc(x.group) + '</p>';
      rows += '<label class="pc-opt"><input type="radio" name="' + name + '" value="' + x.id + '"' + (cur === x.id ? " checked" : "") + '><span><b>' + esc(x.name) + '</b><small>' + esc(x.desc) + '</small></span></label>';
    });
    box.innerHTML = rows;
  }
  // Auto arrange: puts the photos in a good viewing order, on the phone, for free.
  // The sharpest, most colourful photo goes first (the hook), the next best goes last, and the rest follow in a smooth flow of colour and light.
  function look(it) {
    return new Promise(function (ok) {
      if (it.type === "video" || !it.preview) return ok(null);
      var img = new Image();
      img.onload = function () {
        try {
          var S = 48, c = document.createElement("canvas"); c.width = S; c.height = S;
          var g = c.getContext("2d"); g.drawImage(img, 0, 0, S, S);
          var d = g.getImageData(0, 0, S, S).data, n = S * S, r = 0, gr = 0, b = 0, sat = 0, lum = [], sharp = 0, i;
          for (i = 0; i < n; i++) {
            var R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
            r += R; gr += G; b += B; sat += mx ? (mx - mn) / mx : 0; lum.push(0.3 * R + 0.59 * G + 0.11 * B);
          }
          for (i = 0; i < n - 1; i++) if ((i + 1) % S) sharp += Math.abs(lum[i] - lum[i + 1]) + Math.abs(lum[i] - lum[Math.min(n - 1, i + S)]);
          var mean = lum.reduce(function (a, v) { return a + v; }, 0) / n, sd = Math.sqrt(lum.reduce(function (a, v) { return a + (v - mean) * (v - mean); }, 0) / n);
          ok({ r: r / n, g: gr / n, b: b / n, sat: sat / n, sharp: sharp / n, contrast: sd, lum: mean });
        } catch (e) { ok(null); }
      };
      img.onerror = function () { ok(null); };
      img.src = it.preview;
    });
  }
  async function autoArrange() {
    if (st.items.length < 3) return fnote("Add at least 3 photos first.");
    fnote("Looking at your photos…", "success");
    var feats = [];
    for (var i = 0; i < st.items.length; i++) feats.push(await look(st.items[i]));
    var seen = feats.filter(Boolean);
    if (seen.length < 3) return fnote("I could not look at enough of these photos. Try Let AI plan it instead.");
    var mx = { sharp: 1, sat: 0.01, contrast: 1 };
    seen.forEach(function (f) { mx.sharp = Math.max(mx.sharp, f.sharp); mx.sat = Math.max(mx.sat, f.sat); mx.contrast = Math.max(mx.contrast, f.contrast); });
    var nodes = st.items.map(function (it, k) {
      var f = feats[k]; if (!f) return { it: it, k: k, score: -1, f: null };
      return { it: it, k: k, f: f, score: 0.5 * f.sharp / mx.sharp + 0.3 * f.sat / mx.sat + 0.2 * f.contrast / mx.contrast };
    });
    var withF = nodes.filter(function (x) { return x.f; }), noF = nodes.filter(function (x) { return !x.f; });
    withF.sort(function (a, b) { return b.score - a.score; });
    var first = withF[0], last = withF.length >= 4 ? withF[1] : null;
    var rest = withF.filter(function (x) { return x !== first && x !== last; }), order = [first], cur = first;
    function dist(a, b) { var dr = a.f.r - b.f.r, dg = a.f.g - b.f.g, db = a.f.b - b.f.b, dl = a.f.lum - b.f.lum; return dr * dr + dg * dg + db * db + dl * dl; }
    while (rest.length) {
      var bi = 0, bd = Infinity;
      rest.forEach(function (x, j) { var dd = dist(cur, x); if (dd < bd) { bd = dd; bi = j; } });
      cur = rest.splice(bi, 1)[0]; order.push(cur);
    }
    if (last) order.push(last);
    order = order.concat(noF);
    st.items = order.map(function (x) { return x.it; }); st.ai = null;
    paintItems(); updateAll();
    fnote("Arranged: your strongest photo first, the next best last, and a smooth flow in between." + (noF.length ? " Videos and link photos stay at the end." : ""), "success");
  }
  function paintItems() {
    $r("#pcItems").innerHTML = st.items.map(function (it, i) {
      return '<div class="pc-item" data-id="' + it.id + '">' +
        (it.type === "video" ? '<video src="' + it.preview + '#t=0.3" muted playsinline preload="metadata"></video>' : '<img alt="Photo ' + (i + 1) + '" src="' + it.preview + '">') +
        '<div class="pc-item-body"><b>' + (i + 1) + (it.type === "video" ? " · video" : "") + '</b>' +
        '<input class="pc-cap" data-id="' + it.id + '" type="text" maxlength="90" placeholder="' + esc(slotHint(i)) + '" value="' + esc(it.caption || "") + '" autocomplete="off">' +
        (i > 0 ? transSelect(it) : '') +
        '<div class="pc-time"><span>Time on this ' + (it.type === "video" ? "video" : "photo") + '</span>' + timeStrip("item", it.seconds || 0, it.id) + '</div>' +
        '<div class="pc-btns"><button type="button" class="secondary-btn pc-up" aria-label="Move up">↑</button><button type="button" class="secondary-btn pc-down" aria-label="Move down">↓</button><button type="button" class="secondary-btn pc-del" aria-label="Remove">✕</button></div></div></div>';
    }).join("");
    root.querySelectorAll('.tw[data-kind="item"]').forEach(function (tw) { var it = find(+tw.dataset.id); twSync(tw, it && it.seconds || 0); });
  }
  function itemClick(e) {
    var row = e.target.closest(".pc-item");
    if (!row) return;
    var id = +row.dataset.id, i = st.items.indexOf(find(id));
    if (e.target.closest(".pc-up") && i > 0) { var a = st.items[i - 1]; st.items[i - 1] = st.items[i]; st.items[i] = a; }
    else if (e.target.closest(".pc-down") && i < st.items.length - 1) { var b = st.items[i + 1]; st.items[i + 1] = st.items[i]; st.items[i] = b; }
    else if (e.target.closest(".pc-del")) { try { URL.revokeObjectURL(st.items[i].preview); } catch (x) {} st.items.splice(i, 1); st.ai = null; }
    else return;
    paintItems(); updateAll();
  }

  // ---- Costs and length ----
  function sizes() { return Array.prototype.map.call(root.querySelectorAll(".pc-size:checked"), function (c) { return c.value; }); }
  function total() {
    var sec = Math.max(MIN_SEC, Math.min(8, parseFloat($r("#pcSeconds").value) || 3));
    var sum = st.items.reduce(function (t, it) { return t + Math.max(MIN_SEC, Math.min(8, it.seconds || sec)); }, 0);
    return sum + ($r("#pcClosing").checked ? CLOSING : 0);
  }
  function updateAll() {
    var n = sizes().length, len = Math.round(total());
    var t = st.items.length ? st.items.length + " item" + (st.items.length === 1 ? "" : "s") + " · about " + len + " seconds · " : "";
    t += n + " credit" + (n === 1 ? "" : "s") + " (1 per size)";
    if (len > MAX_SECONDS) t += ". Too long: a clip can be " + MAX_SECONDS + " seconds at most. Use fewer photos or fewer seconds each.";
    $r("#pcCost").textContent = t;
    var tp = st.tpl && TEMPLATES[st.tpl], note = $r("#pcTplNote");
    if (tp) {
      var have = st.items.length;
      note.textContent = tp.name + " works best with " + tp.n + " photos. You have " + have + "." + (have && have !== tp.n ? " That's fine. Each photo keeps its time." : "");
      note.classList.remove("hidden");
    } else note.classList.add("hidden");
  }

  // ---- Uploading ----
  async function ensureUploaded() {
    var need = st.items.filter(function (it) { return !it.key; });
    var photos = need.filter(function (it) { return it.type === "photo"; });
    if (photos.length) {
      var d = await H.call({ action: "photo_upload", kinds: photos.map(function () { return "jpg"; }) });
      var bar = H.makeBar(msg());
      try {
        for (var i = 0; i < photos.length; i++) {
          bar.set(Math.round(i / photos.length * 100), "Uploading photo " + (i + 1) + " of " + photos.length);
          await H.putFile(d.files[i].putUrl, photos[i].blob);
          photos[i].key = d.files[i].key;
        }
      } finally { bar.remove(); }
    }
    for (var j = 0; j < need.length; j++) {
      if (need[j].type === "video" && !need[j].key) need[j].key = await H.uploadVideo(need[j].file, msg());
    }
    saveDraft();
  }
  function itemsPayload() {
    return st.items.map(function (it) { return { key: it.key, type: it.type, caption: it.caption || "", seconds: it.seconds || undefined, transition: it.transition || undefined }; });
  }

  // ---- AI plan ----
  async function askAI() {
    if (st.busy) return;
    if (!requireLogin("Log in to use Photo clips.", "clips")) return;
    if (!st.items.length) return say("Add your photos first.");
    if (!$r("#pcOwns").checked) {
      var own = $r("#pcOwns").closest("label"); if (own && own.scrollIntoView) own.scrollIntoView({ block: "center" });
      return say("Tick the box \"I own these photos or have permission to use them\" above the button, then tap Let AI plan it again.");
    }
    st.busy = true; $r("#pcAI").disabled = true; say("");
    try {
      await ensureUploaded();
      var started = await H.call({ action: "story_start", owns: true, items: itemsPayload(), description: $r("#pcDesc").value, businessName: $r("#pcCName").value });
      var done = await H.track(started.jobId, msg(), "Starting");
      applyStory(done.story);
      say("Plan ready. Check the captions and style, then tap Make my clip. (1 extra credit used)", "success");
    } catch (e) { say(e.message || "The AI plan failed."); }
    finally { st.busy = false; $r("#pcAI").disabled = false; }
  }
  function applyStory(s) {
    if (!s) return;
    var order = Array.isArray(s.order) ? s.order : [];
    var old = st.items.slice();
    if (order.length === old.length) {
      var next = order.map(function (n) { return old[n - 1]; });
      if (next.every(Boolean)) st.items = next;
    }
    (s.captions || []).forEach(function (c, i) { if (st.items[i]) st.items[i].caption = c || ""; });
    if (s.look) setPick("look", s.look);
    if (s.transition) setPick("transition", s.transition);
    if (s.motion) setPick("motion", s.motion);
    if (s.effect) setPick("effect", s.effect);
    if (s.captionStyle) setPick("cstyle", s.captionStyle);
    if (s.strength) $r("#pcStrength").value = s.strength;
    if (s.secondsPerItem) $r("#pcSeconds").value = Math.max(MIN_SEC, Math.min(8, Number(s.secondsPerItem) || 3));
    if (s.title != null) $r("#pcTitle").value = s.title || "";
    if (s.closing && s.closing.line) $r("#pcCLine").value = s.closing.line;
    st.ai = { summary: s.summary || "", tags: s.tags || [] };
    paintItems(); updateAll();
  }

  // ---- Voiceover ----
  async function toggleRec() {
    var btn = $r("#pcRec");
    if (st.rec) { st.rec.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) return say("Recording is not supported on this phone or browser.");
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      var chunks = [], rec = new MediaRecorder(stream), t0 = Date.now();
      st.rec = rec;
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      var tick = setInterval(function () {
        var s = Math.round((Date.now() - t0) / 1000);
        $r("#pcRecStatus").textContent = "Recording… " + s + "s";
        if (s >= 60) rec.stop();
      }, 500);
      rec.onstop = function () {
        clearInterval(tick); stream.getTracks().forEach(function (t) { t.stop(); }); st.rec = null;
        var secs = Math.max(1, (Date.now() - t0) / 1000), blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        btn.textContent = "Record again";
        if (blob.size < 2000) { $r("#pcRecStatus").textContent = "Nothing was recorded. Try again."; return; }
        st.voice = { blob: blob, seconds: secs, key: "" };
        var a = $r("#pcRecAudio"); a.src = URL.createObjectURL(blob); a.classList.remove("hidden");
        $r("#pcRecClear").classList.remove("hidden"); $r("#pcMatch").classList.remove("hidden");
        $r("#pcRecStatus").textContent = "Recorded " + Math.round(secs) + " seconds.";
      };
      rec.start();
      btn.textContent = "Stop recording";
    } catch (e) {
      st.rec = null;
      say("The microphone is not allowed. Allow it for AUCTIFEX in your phone settings, then try again.");
    }
  }
  function clearVoice() {
    st.voice = null;
    var a = $r("#pcRecAudio"); a.removeAttribute("src"); a.classList.add("hidden");
    $r("#pcRecClear").classList.add("hidden"); $r("#pcMatch").classList.add("hidden");
    $r("#pcRec").textContent = "Start recording"; $r("#pcRecStatus").textContent = "Up to 60 seconds. Your music will play quietly under your voice.";
  }
  function matchVoice() {
    if (!st.voice || !st.items.length) return;
    var closing = $r("#pcClosing").checked ? CLOSING : 0;
    var per = Math.max(MIN_SEC, Math.min(8, Math.round((st.voice.seconds - closing) / st.items.length * 2) / 2));
    $r("#pcSeconds").value = per;
    updateAll();
    toast("Each photo now lasts " + per + " seconds.");
  }

  // ---- Making ----
  function settings(size) {
    var c = $r("#pcClosing").checked ? { name: $r("#pcCName").value.trim(), line: $r("#pcCLine").value.trim(), contact: $r("#pcCContact").value.trim() } : null;
    if (c && !(c.name || c.line || c.contact)) c = null;
    var b = H.brand();
    return {
      action: "photos_start", owns: true, items: itemsPayload(), size: size,
      look: val("look"), strength: $r("#pcStrength").value, transition: val("transition"), motion: val("motion"),
      captionStyle: val("cstyle"), captionPos: $r("#pcCapPos").value, fit: val("fit") || "fill",
      seconds: parseFloat($r("#pcSeconds").value) || 3, title: $r("#pcTitle").value.trim(), closing: c,
      description: $r("#pcDesc").value, businessName: $r("#pcCName").value,
      logo: !!(b.logo && $r("#pcLogo").checked), logoPos: b.pos, logoSize: b.size,
      music: !!(b.music && $r("#pcMusic").checked), musicVol: b.vol,
      voice: st.voice && st.voice.key || undefined,
      fx: JSON.stringify({
        effect: val("effect") || "none", opening: val("opening") || "fadeblack", ending: val("ending") || "fadeblack", anim: val("anim") || "fade",
        frame: val("frame") || "none", counter: val("counter") || "none", collage: val("collage") || "none",
        tag: { text: $r("#pcTagText").value.trim(), pos: $r("#pcTagPos").value }, sounds: $r("#pcSounds").checked, musicStart: $r("#pcMusicStart").checked ? "start" : "best"
      })
    };
  }

  async function makeAll() {
    try { await makeAllNow(); }
    catch (e) { st.busy = false; var b = $r("#pcMake"); if (b) b.disabled = false; say("Something went wrong: " + ((e && e.message) || e)); }
  }
  async function makeAllNow() {
    toast("Making your clip…");
    if (st.busy) return say("Your clip is still being made. Please wait.", "success");
    if (!requireLogin("Log in to use Photo clips.", "clips")) return;
    if (!st.items.length) return say("Add your photos first.");
    var list = sizes();
    if (!list.length) return say("Choose at least one size.");
    if (!$r("#pcOwns").checked) {
      var own = $r("#pcOwns").closest("label"); if (own && own.scrollIntoView) own.scrollIntoView({ block: "center" });
      return say("Tick the box \"I own these photos or have permission to use them\" above the button, then tap Make my clip again.");
    }
    if (total() > MAX_SECONDS) return say("That is too long. A clip can be " + MAX_SECONDS + " seconds at most.");
    st.busy = true; $r("#pcMake").disabled = true; say("Starting… getting your photos ready.", "success");
    try {
      await ensureUploaded();
      if (st.voice && !st.voice.key) {
        var d = await H.call({ action: "photo_upload", kinds: ["voice"] });
        await H.putFile(d.files[0].putUrl, st.voice.blob);
        st.voice.key = d.files[0].key;
      }
      for (var i = 0; i < list.length; i++) {
        say("Making the " + list[i] + " clip (" + (i + 1) + " of " + list.length + ")…", "success");
        var started = await H.call(settings(list[i]));
        await H.track(started.jobId, msg(), "Starting");
        var blob = await H.fetchClip(started.jobId);
        addResult(blob, list[i]);
      }
      say("Done. Download or share your clip below.", "success");
      noteHistory(list);
      if (window.logWork && !window.saveClipsNote) window.logWork();
      saveDraft();
    } catch (e) { say(e.message || "The clip could not be made."); }
    finally { st.busy = false; $r("#pcMake").disabled = false; }
  }

  var LABEL = { vertical: "Vertical", square: "Square", wide: "Wide", original: "Original size" };
  function caption() {
    var t = [($r("#pcTitle").value || "").trim(), (st.ai && st.ai.summary) || ""].filter(Boolean).join("\n\n");
    var tags = (st.ai && st.ai.tags || []).map(function (x) { return "#" + x; }).join(" ");
    return (t + (tags ? "\n\n" + tags : "")).trim();
  }
  function addResult(blob, size) {
    var href = URL.createObjectURL(blob), n = ++st.seq, name = "auctifex-photo-clip-" + size + ".mp4";
    st.results[n] = { blob: blob, name: name };
    $r("#pcResults").insertAdjacentHTML("afterbegin",
      '<div class="clip-card pc-result" data-r="' + n + '"><p class="th-kicker">' + LABEL[size] + ' clip</p>' +
      '<video controls playsinline preload="auto" src="' + href + '#t=0.3"></video>' +
      '<div class="th-actions"><button type="button" class="primary-btn th-btn pc-dl">Download clip</button>' +
      '<button type="button" class="secondary-btn pc-share">Share to an app</button>' +
      '<button type="button" class="secondary-btn pc-sched">Schedule a post</button></div>' +
      (caption() ? '<div class="th-actions"><button type="button" class="secondary-btn pc-copy">Copy caption and tags</button></div>' : "") +
      '<p class="message pc-rmsg"></p></div>');
  }
  async function resultClick(e) {
    var card = e.target.closest(".pc-result");
    if (!card) return;
    var r = st.results[+card.dataset.r], m = card.querySelector(".pc-rmsg");
    try {
      if (e.target.closest(".pc-dl")) { var a = await H.deliverClip(r.blob, r.name, false); if (a) showMessage(m, a, "success"); }
      else if (e.target.closest(".pc-share")) { var b = await H.deliverClip(r.blob, r.name, true); if (b) showMessage(m, b, "success"); }
      else if (e.target.closest(".pc-sched")) {
        go("reminders");
        $("reminderTitle").value = ("Post clip: " + ($r("#pcTitle").value || "photo clip")).slice(0, 200);
        $("reminderNote").value = caption();
        toast("Caption added. Pick a time, and download your clip to post it.");
      } else if (e.target.closest(".pc-copy")) {
        copyText(caption()).then(function (ok) { toast(ok ? "Copied" : "Could not copy"); });
      }
    } catch (err) { showMessage(m, err.message || "That did not work."); }
  }

  // One short note per finished run goes into History
  function noteHistory(list) {
    try {
      var look = byId(M.looks, val("look")).name, tr = byId(M.transitions, val("transition")).name, mo = byId(M.motions, val("motion")).name;
      var title = "Clips: Photo clip, " + st.items.length + " item" + (st.items.length === 1 ? "" : "s");
      var text = "Look: " + look + ". Transition: " + tr + ". Motion: " + mo + ". Sizes: " + list.map(function (x) { return LABEL[x]; }).join(", ") + "." +
        ($r("#pcTitle").value ? "\nTitle: " + $r("#pcTitle").value : "") + (st.ai && st.ai.summary ? "\n\n" + st.ai.summary : "") +
        "\n\n" + list.length + " credit" + (list.length === 1 ? "" : "s") + " used. The video files are not kept here, so download your clips when they are ready.";
      if (window.saveClipsNote) window.saveClipsNote(title, text); else if (window.logWork) window.logWork();
    } catch (e) { if (window.logWork) window.logWork(); }
  }

  // ---- Drafts: settings and uploaded photo keys are kept on this phone for 7 days ----
  function draftKey() { return "auc_photo_draft_" + (typeof currentUser !== "undefined" && currentUser ? currentUser.id : ""); }
  function draftInfo() {
    try {
      var d = JSON.parse(localStorage.getItem(draftKey()) || "null");
      if (!d || Date.now() - d.at > 7 * 86400000 || !d.items || !d.items.length) return null;
      return d;
    } catch (e) { return null; }
  }
  function saveDraft() {
    try {
      if (!st.items.length || st.items.some(function (it) { return !it.key; })) return;
      localStorage.setItem(draftKey(), JSON.stringify({
        at: Date.now(), items: st.items.map(function (it) { return { key: it.key, type: it.type, caption: it.caption || "", transition: it.transition || "" }; }),
        look: val("look"), transition: val("transition"), motion: val("motion"), cstyle: val("cstyle"), strength: $r("#pcStrength").value,
        effect: val("effect"), opening: val("opening"), ending: val("ending"), anim: val("anim"), frame: val("frame"), counter: val("counter"), collage: val("collage"),
        tagText: $r("#pcTagText").value, tagPos: $r("#pcTagPos").value, sounds: $r("#pcSounds").checked, musicStart: $r("#pcMusicStart").checked,
        capPos: $r("#pcCapPos").value, seconds: $r("#pcSeconds").value, fit: val("fit"), title: $r("#pcTitle").value, desc: $r("#pcDesc").value,
        cname: $r("#pcCName").value, cline: $r("#pcCLine").value, ccontact: $r("#pcCContact").value, closing: $r("#pcClosing").checked
      }));
    } catch (e) { /* drafts are a convenience */ }
  }
  async function loadDraft() {
    var d = draftInfo();
    if (!d) return;
    try {
      var keys = d.items.map(function (i) { return i.key; });
      var res = await H.call({ action: "photo_urls", keys: keys });
      st.items = d.items.filter(function (i) { return res.urls[i.key]; }).map(function (i) {
        return { id: ++st.seq, type: i.type, key: i.key, preview: res.urls[i.key], caption: i.caption || "", transition: i.transition || "" };
      });
      if (!st.items.length) throw new Error("Those photos have expired. Please add them again.");
      setPick("look", d.look); setPick("transition", d.transition); setPick("motion", d.motion); setPick("cstyle", d.cstyle);
      ["effect", "opening", "ending", "anim", "frame", "counter", "collage"].forEach(function (k) { if (d[k]) setPick(k, d[k]); });
      $r("#pcTagText").value = d.tagText || ""; if (d.tagPos) $r("#pcTagPos").value = d.tagPos; $r("#pcSounds").checked = !!d.sounds; $r("#pcMusicStart").checked = !!d.musicStart;
      $r("#pcStrength").value = d.strength; $r("#pcCapPos").value = d.capPos; $r("#pcSeconds").value = d.seconds;
      var fit = $r('input[name="pc_fit"][value="' + (d.fit || "fill") + '"]'); if (fit) { fit.checked = true; fit.dispatchEvent(new Event("change", { bubbles: true })); }
      $r("#pcTitle").value = d.title || ""; $r("#pcDesc").value = d.desc || ""; $r("#pcCName").value = d.cname || ""; $r("#pcCLine").value = d.cline || ""; $r("#pcCContact").value = d.ccontact || "";
      $r("#pcClosing").checked = d.closing !== false; $r("#pcClosingBox").classList.toggle("hidden", !$r("#pcClosing").checked);
      paintItems(); updateAll(); say("Draft loaded.", "success");
    } catch (e) { say(e.message || "The draft could not be opened."); }
  }

  return { mount: mount, open: open, refresh: refresh, _templates: TEMPLATES };
})();
