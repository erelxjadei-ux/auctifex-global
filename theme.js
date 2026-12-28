/* © 2026 AUCTIFEX. All rights reserved. */
/* Theme engine and Theme studio.
   Everything in the app reads its look from CSS variables set here.
   New screens must use those variables only (see THEME.md). */
(function () {
  "use strict";
  var KEY = "auc_theme";

  var PRESETS = {
    silver:   { name: "Black & Silver", bg: "#090a0c", card: "#13161b", text: "#f4f5f7", accent: "#c5c9d0" },
    midnight: { name: "Midnight Blue",  bg: "#071226", card: "#0e1d38", text: "#eaf1ff", accent: "#5aa2ff" },
    emerald:  { name: "Emerald",        bg: "#06130e", card: "#0d2019", text: "#e9fbf2", accent: "#2fd38c" },
    sunset:   { name: "Sunset",         bg: "#140a08", card: "#24130f", text: "#fff1e8", accent: "#ff8a4c" },
    royal:    { name: "Royal Purple",   bg: "#0e0919", card: "#1a1230", text: "#f3edff", accent: "#a678ff" },
    rose:     { name: "Rose",           bg: "#160a10", card: "#26121b", text: "#ffeef4", accent: "#ff5f93" },
    gold:     { name: "Black & Gold",   bg: "#0a0805", card: "#17130a", text: "#fbf6e8", accent: "#e0b24a" },
    snow:     { name: "Snow (light)",   bg: "#f4f5f8", card: "#ffffff", text: "#14171c", accent: "#3a5bd9" },
    sand:     { name: "Sand (light)",   bg: "#f6f1e7", card: "#fffdf8", text: "#2a2318", accent: "#b8691f" },
    mint:     { name: "Mint (light)",   bg: "#eef7f2", card: "#ffffff", text: "#10231a", accent: "#17a068" }
  };

  var FONTS = {
    system:   ["Classic",  "Arial, Helvetica, sans-serif"],
    modern:   ["Modern",   "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"],
    friendly: ["Friendly", "'Trebuchet MS', 'Segoe UI', Verdana, sans-serif"],
    serif:    ["Serif",    "Georgia, 'Times New Roman', serif"],
    elegant:  ["Elegant",  "'Palatino Linotype', Palatino, 'Book Antiqua', serif"],
    mono:     ["Mono",     "ui-monospace, Menlo, Consolas, monospace"]
  };

  var SIZES = [["Small", 0.92], ["Normal", 1], ["Large", 1.1], ["Extra large", 1.2]];

  var DEFAULT = {
    preset: "midnight", bg: PRESETS.midnight.bg, card: PRESETS.midnight.card,
    text: PRESETS.midnight.text, accent: PRESETS.midnight.accent,
    font: "serif", radius: 22, scale: 1, glow: true
  };

  // ---------- colour helpers ----------
  function isHex(v) { return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v); }
  function rgb(h) { var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function hex(c) {
    return "#" + c.map(function (v) {
      return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    }).join("");
  }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return hex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; })); }
  function rgba(h, a) { return "rgba(" + rgb(h).join(",") + "," + a + ")"; }
  function lum(h) {
    var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    if (l1 < l2) { var t = l1; l1 = l2; l2 = t; }
    return (l1 + 0.05) / (l2 + 0.05);
  }

  // ---------- load, check and save ----------
  function clean(t) {
    t = t && typeof t === "object" ? t : {};
    var out = {};
    ["bg", "card", "text", "accent"].forEach(function (k) { out[k] = isHex(t[k]) ? t[k].toLowerCase() : DEFAULT[k]; });
    out.preset = t.preset === "custom" || PRESETS[t.preset] ? t.preset : "custom";
    out.font = FONTS[t.font] ? t.font : DEFAULT.font;
    var r = Number(t.radius); out.radius = isFinite(r) ? Math.max(0, Math.min(32, Math.round(r))) : DEFAULT.radius;
    var s = Number(t.scale); out.scale = SIZES.some(function (z) { return z[1] === s; }) ? s : 1;
    out.glow = t.glow === false ? false : true;
    return out;
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        // W.F 103: Midnight Blue is the new base. A phone still on the old black default moves over once.
        if (saved && saved.preset === "silver" && !localStorage.getItem(KEY + "_blue")) {
          localStorage.setItem(KEY + "_blue", "1");
          saved = Object.assign({}, saved, { preset: "midnight", bg: PRESETS.midnight.bg, card: PRESETS.midnight.card, text: PRESETS.midnight.text, accent: PRESETS.midnight.accent });
          localStorage.setItem(KEY, JSON.stringify(saved));
        }
        return clean(saved);
      }
    } catch (e) {}
    return clean(DEFAULT);
  }

  var current = load();

  function apply(t) {
    var root = document.documentElement, dark = lum(t.bg) < 0.4;
    var v = {
      "--bg": t.bg, "--black": t.bg,
      "--card": t.card, "--panel": t.card,
      "--card-2": mix(t.card, t.text, 0.07), "--panel-light": mix(t.card, t.text, 0.07),
      "--line": mix(t.card, t.text, 0.16), "--border": mix(t.card, t.text, 0.18),
      "--text": t.text, "--white": t.text, "--silver-hi": t.text,
      "--muted": mix(t.text, t.bg, 0.42), "--silver-lo": mix(t.text, t.bg, 0.38), "--ash": mix(t.text, t.bg, 0.45),
      "--silver": t.accent, "--steel": mix(t.accent, t.bg, 0.5),
      "--accent": t.accent, "--accent-hi": mix(t.accent, "#ffffff", 0.3), "--accent-lo": mix(t.accent, "#000000", 0.25),
      "--on-accent": contrast(t.accent, "#0b0d11") >= contrast(t.accent, "#ffffff") ? "#0b0d11" : "#ffffff",
      "--bg-a": rgba(t.bg, 0.92), "--shadow": dark ? "rgba(0,0,0,.4)" : "rgba(30,40,70,.14)",
      "--soft": mix(t.card, t.text, 0.04), "--tint": rgba(t.accent, dark ? 0.14 : 0.12),
      "--success": dark ? "#48b58b" : "#16805a", "--danger": dark ? "#e07878" : "#c0392b", "--amber": dark ? "#d69a35" : "#a8700f",
      "--glow": t.glow ? "radial-gradient(900px 420px at 50% -120px, " + rgba(t.accent, dark ? 0.16 : 0.2) + ", transparent 70%)" : "none",
      "--radius": t.radius + "px", "--r-sm": Math.round(t.radius * 0.45) + "px", "--r-xs": Math.round(t.radius * 0.3) + "px",
      "--font": FONTS[t.font][1], "--scale": String(t.scale)
    };
    Object.keys(v).forEach(function (k) { root.style.setProperty(k, v[k]); });
    root.style.colorScheme = dark ? "dark" : "light";
    root.setAttribute("data-mode", dark ? "dark" : "light");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t.bg);
  }

  apply(current);

  var api = {
    presets: PRESETS, fonts: FONTS, sizes: SIZES,
    onSave: null,
    get: function () { return JSON.parse(JSON.stringify(current)); },
    set: function (patch, persist) {
      current = clean(Object.assign({}, current, patch));
      apply(current);
      if (persist !== false) {
        try { localStorage.setItem(KEY, JSON.stringify(current)); } catch (e) {}
        if (typeof api.onSave === "function") { try { api.onSave(api.get()); } catch (e) {} }
      }
      return api.get();
    },
    hasSaved: function () { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } },
    reset: function () { return api.set(DEFAULT); },
    contrast: contrast
  };
  window.AucTheme = api;

  // ---------- Theme studio ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function mount(box) {
    if (!box) return;
    var t = api.get();
    var presetHtml = Object.keys(PRESETS).map(function (id) {
      var p = PRESETS[id];
      return '<button type="button" class="th-preset' + (t.preset === id ? " on" : "") + '" data-preset="' + id + '" aria-label="' + esc(p.name) + '">' +
        '<span class="th-dots" style="background:' + p.bg + '"><i style="background:' + p.card + '"></i><i style="background:' + p.accent + '"></i></span>' +
        '<span>' + esc(p.name) + "</span></button>";
    }).join("");
    var colours = [["bg", "Background"], ["card", "Cards"], ["text", "Text"], ["accent", "Accent"]].map(function (c) {
      return '<label class="th-colour"><span>' + c[1] + '</span><input type="color" data-colour="' + c[0] + '" value="' + t[c[0]] + '"><code>' + t[c[0]] + "</code></label>";
    }).join("");
    var fonts = Object.keys(FONTS).map(function (id) {
      return '<option value="' + id + '"' + (t.font === id ? " selected" : "") + ">" + FONTS[id][0] + "</option>";
    }).join("");
    var sizes = SIZES.map(function (z) {
      return '<button type="button" class="th-size' + (t.scale === z[1] ? " on" : "") + '" data-scale="' + z[1] + '">' + z[0] + "</button>";
    }).join("");

    box.innerHTML =
      '<div class="th-preview client-card"><p class="th-kicker">Live preview</p><h3>Your AUCTIFEX</h3>' +
      '<p class="welcome-description">This is how cards, text and buttons will look.</p>' +
      '<div class="th-row"><button type="button" class="primary-btn th-btn">Main button</button><button type="button" class="secondary-btn">Second button</button></div>' +
      '<input type="text" placeholder="A text box" aria-label="Preview text box"></div>' +
      "<h3>Ready-made themes</h3><div class=\"th-presets\">" + presetHtml + "</div>" +
      "<h3>Make it your own</h3><div class=\"th-colours\">" + colours + "</div>" +
      '<p id="thWarn" class="message" aria-live="polite"></p>' +
      '<label class="th-field"><span>Font</span><select id="thFont">' + fonts + "</select></label>" +
      '<label class="th-field"><span>Roundness: <b id="thRadiusVal">' + t.radius + '</b></span><input id="thRadius" type="range" min="0" max="32" step="1" value="' + t.radius + '"></label>' +
      '<div class="th-field"><span>Text size</span><div class="th-sizes">' + sizes + "</div></div>" +
      '<label class="th-check"><input id="thGlow" type="checkbox"' + (t.glow ? " checked" : "") + "> Soft glow behind the page</label>" +
      '<div class="th-actions"><button type="button" id="thRandom" class="secondary-btn">Surprise me</button>' +
      '<button type="button" id="thReset" class="secondary-btn">Back to default</button></div>' +
      '<p class="welcome-description">Changes are saved on this device and follow your account to new devices.</p>';

    function warn() {
      var cur = api.get(), el = box.querySelector("#thWarn"), msgs = [];
      if (contrast(cur.text, cur.bg) < 4.5) msgs.push("Text on the background is hard to read. Try a lighter or darker Text colour.");
      if (contrast(cur.text, cur.card) < 4.5) msgs.push("Text on cards is hard to read.");
      if (contrast(cur.accent, cur.bg) < 2) msgs.push("The accent is close to the background colour and may be hard to see.");
      el.textContent = msgs.join(" ");
      el.className = "message" + (msgs.length ? " error" : "");
    }
    function refresh() { mount(box); }

    box.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = PRESETS[b.dataset.preset];
        api.set({ preset: b.dataset.preset, bg: p.bg, card: p.card, text: p.text, accent: p.accent });
        refresh();
      });
    });
    box.querySelectorAll("[data-colour]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        var patch = { preset: "custom" }; patch[inp.dataset.colour] = inp.value;
        api.set(patch, false);
        inp.parentNode.querySelector("code").textContent = inp.value;
        box.querySelectorAll(".th-preset.on").forEach(function (x) { x.classList.remove("on"); });
        warn();
      });
      inp.addEventListener("change", function () {
        var patch = { preset: "custom" }; patch[inp.dataset.colour] = inp.value;
        api.set(patch); warn();
      });
    });
    box.querySelector("#thFont").addEventListener("change", function (e) { api.set({ font: e.target.value }); });
    var rad = box.querySelector("#thRadius");
    rad.addEventListener("input", function () { box.querySelector("#thRadiusVal").textContent = rad.value; api.set({ radius: +rad.value }, false); });
    rad.addEventListener("change", function () { api.set({ radius: +rad.value }); });
    box.querySelectorAll("[data-scale]").forEach(function (b) {
      b.addEventListener("click", function () { api.set({ scale: +b.dataset.scale }); refresh(); });
    });
    box.querySelector("#thGlow").addEventListener("change", function (e) { api.set({ glow: e.target.checked }); });
    box.querySelector("#thReset").addEventListener("click", function () { api.reset(); refresh(); });
    box.querySelector("#thRandom").addEventListener("click", function () {
      var hue = Math.floor(Math.random() * 360), dark = Math.random() < 0.7;
      function hsl(h, s, l) {
        s /= 100; l /= 100;
        var a = s * Math.min(l, 1 - l);
        function f(n) { var k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); }
        return hex([f(0) * 255, f(8) * 255, f(4) * 255]);
      }
      var patch = dark
        ? { bg: hsl(hue, 45, 6), card: hsl(hue, 38, 12), text: hsl(hue, 40, 95), accent: hsl((hue + 150) % 360, 85, 62) }
        : { bg: hsl(hue, 40, 95), card: "#ffffff", text: hsl(hue, 45, 10), accent: hsl((hue + 150) % 360, 65, 40) };
      patch.preset = "custom";
      api.set(patch); refresh();
    });
    warn();
  }

  api.mount = mount;
})();
