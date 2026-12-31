// AUCTIFEX Clips: photo clips (W.F 109 and 110).
// runPhotos(): joins photos (and short videos) into one clip with looks, transitions, motion, captions,
//   an opening title, a closing card, logo, music and a voiceover, all in a single ffmpeg pass.
// runStory(): the AI looks at the photos and the user's description, and suggests the order, captions and style.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const fx = require("./fx");

const FPS = 25;
const MAX_ITEMS = 20;
const MAX_TOTAL = 65;       // seconds, including the closing card
const CLOSING_SECONDS = 3.5;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_BYTES = 130 * 1024 * 1024;

module.exports = function makePhotos(deps) {
  const { ffmpeg, download, HttpError, BRAND_HOST, LOGO_PCT, LOGO_POS, MUSIC_VOL, gemini } = deps;

  async function fetchR2(rawUrl, dest, max, what) {
    let u;
    try { u = new URL(String(rawUrl)); } catch { throw new HttpError("The " + what + " link is not valid.", 400); }
    if (u.protocol !== "https:" || !BRAND_HOST.test(u.hostname)) throw new HttpError("That " + what + " is not allowed.", 400);
    try { await download(String(rawUrl), dest, 0, undefined, max); }
    catch (e) { throw new HttpError(/too large/i.test(e.message) ? "One " + what + " is too large." : "Could not get your " + what + ". It may have expired, so please add it again.", 400); }
  }

  function probe(file) {
    return new Promise(resolve => {
      const p = spawn("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file], { stdio: ["ignore", "pipe", "ignore"] });
      let out = ""; p.stdout.on("data", d => { out += d; });
      p.on("close", () => { try { const j = JSON.parse(out); const v = (j.streams || []).find(s => s.codec_type === "video"); resolve({ video: !!v, audio: (j.streams || []).some(s => s.codec_type === "audio"), w: v && v.width, h: v && v.height, duration: Number(j.format && j.format.duration) || 0 }); } catch { resolve({}); } });
      p.on("error", () => resolve({}));
    });
  }

  function sniffExt(file) {
    const b = Buffer.alloc(12); const fd = fs.openSync(file, "r"); fs.readSync(fd, b, 0, 12, 0); fs.closeSync(fd);
    if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
    if (b[0] === 0x89 && b[1] === 0x50) return "png";
    if (b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") return "webp";
    return "bin";
  }

  // ---- Text on the clip: an ASS subtitle file (captions, opening title, closing card, tag, counter) ----
  function assTime(t) {
    t = Math.max(0, t);
    return Math.floor(t / 3600) + ":" + String(Math.floor((t % 3600) / 60)).padStart(2, "0") + ":" + (t % 60).toFixed(2).padStart(5, "0");
  }
  const clean = (s, max, upper) => { let t = String(s || "").replace(/[{}\\]/g, "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max); return upper ? t.toUpperCase() : t; };

  // The extra options from the app. They arrive as one object (or a JSON string); anything unknown becomes the safe default.
  function cleanFx(raw) {
    let o = raw;
    if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = {}; } }
    if (!o || typeof o !== "object") o = {};
    const one = (map, kind, v, d) => (map[v] && (!kind || fx.ok(kind, v)) ? v : d);
    const tag = o.tag && typeof o.tag === "object" ? o.tag : {};
    return {
      effect: one(fx.EFFECT_BY, "effect", String(o.effect || ""), "none"),
      opening: one(fx.OPEN_BY, "opening", String(o.opening || ""), "fadeblack"),
      ending: one(fx.END_BY, "ending", String(o.ending || ""), "fadeblack"),
      anim: one(fx.ANIM_BY, "", String(o.anim || ""), "fade"),
      frame: one(fx.FRAME_BY, "", String(o.frame || ""), "none"),
      counter: one(fx.COUNTER_BY, "", String(o.counter || ""), "none"),
      collage: one(fx.COLLAGE_BY, "", String(o.collage || ""), "none"),
      tagText: clean(tag.text, 22, false), tagPos: fx.TAG_POS[tag.pos] ? tag.pos : "tr",
      sounds: o.sounds === true && fx.ok("sounds", "all"),
      musicStart: o.musicStart === "start" ? "start" : "best"
    };
  }

  const ev = (e, st, W, H, anim, cap) => {
    // One subtitle line with its entrance animation
    const a = anim, text = e.text;
    if (e.style !== "Cap" && e.style !== "Title") return [{ start: e.start, end: e.end, style: e.style, tags: "{\\fad(300,250)}", text }];
    if (a === "pop") return [{ start: e.start, end: e.end, style: e.style, tags: "{\\fscx65\\fscy65\\t(0,170,\\fscx112\\fscy112)\\t(170,300,\\fscx100\\fscy100)\\fad(80,200)}", text }];
    if (a === "slide") {
      const x = Math.round(W / 2), y = e.style === "Title" ? Math.round(H / 2) : cap.y;
      return [{ start: e.start, end: e.end, style: e.style, tags: "{\\move(" + x + "," + (y + Math.round(H * 0.07)) + "," + x + "," + y + ",0,280)\\fad(120,200)}", text }];
    }
    if (a === "type") {
      const chars = Array.from(text), len = chars.length, span = e.end - e.start;
      if (len < 2 || span < 0.8) return [{ start: e.start, end: e.end, style: e.style, tags: "{\\fad(200,200)}", text }];
      const step = Math.min(0.06, (span - 0.5) / len), out = [];
      for (let j = 1; j <= len; j++) {
        const last = j === len, st0 = e.start + (j - 1) * step;
        out.push({ start: st0, end: last ? e.end : e.start + j * step, style: e.style, tags: last ? "{\\fad(0,200)}" : "", text: chars.slice(0, j).join("") + (last ? "" : "{\\alpha&HFF&}" + chars.slice(j).join("")) });
      }
      return out;
    }
    return [{ start: e.start, end: e.end, style: e.style, tags: "{\\fad(300,250)}", text }];
  };

  function writeAss(file, W, H, styleId, posId, events, anim, tagPos) {
    const st = fx.CAP_BY[styleId] || fx.CAP_BY.bold, align = fx.CAPTION_POS[posId] || 2;
    const m = Math.min(W, H), base = Math.round(m * 0.068), size = Math.round(base * st.size);
    const marginV = align === 2 ? Math.round(H * (H > W ? 0.17 : 0.1)) : align === 8 ? Math.round(H * (H > W ? 0.12 : 0.08)) : 20;
    const capY = align === 2 ? H - marginV : align === 8 ? marginV : Math.round(H / 2);
    const style = (name, fontSize, al, mv) => "Style: " + name + "," + st.font + "," + fontSize + ",&H00FFFFFF,&H00FFFFFF," + (st.box ? "&H99000000" : "&H00000000") + ",&H78000000," + st.bold + "," + st.italic + ",0,0,100,100,0,0," + (st.box ? 3 : 1) + "," + (st.box ? 12 : st.outline) + "," + (st.box ? 0 : 1) + "," + al + ",50,50," + mv + ",1\n";
    let out = "[Script Info]\nScriptType: v4.00+\nPlayResX: " + W + "\nPlayResY: " + H + "\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n";
    out += style("Cap", size, align, marginV) + style("Title", Math.round(size * 1.45), 5, 20) + style("Card", Math.round(size * 1.1), 5, 20);
    out += "Style: Tag,DejaVu Sans," + Math.round(m * 0.045) + ",&H00000000,&H00000000,&H0000D7FF,&H00000000,1,0,0,0,100,100,1,0,3,10,0," + (fx.TAG_POS[tagPos] || 9) + ",26,26,26,1\n";
    out += "Style: Lab,DejaVu Sans," + Math.round(m * 0.045) + ",&H00000000,&H00000000,&H0000D7FF,&H00000000,1,0,0,0,100,100,1,0,3,10,0,7,26,26,26,1\n";
    out += "Style: Count,DejaVu Sans," + Math.round(m * 0.042) + ",&H00FFFFFF,&H00FFFFFF,&H00000000,&H78000000,1,0,0,0,100,100,0,0,1,3,1,7,26,26,26,1\n\n";
    out += "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
    for (const e of events) {
      if (!(e.end - e.start >= 0.4) || !e.text) continue;
      for (const l of ev(e, st, W, H, anim, { y: capY })) out += "Dialogue: 0," + assTime(l.start) + "," + assTime(l.end) + "," + l.style + ",,0,0,0,," + (l.tags || "") + l.text + "\n";
    }
    fs.writeFileSync(file, out);
  }

  // ---- The best part of the music ----
  function runQuiet(cmd, args, ms) {
    return new Promise(resolve => {
      const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "ignore"] });
      const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch (e) { /* done */ } resolve(false); }, ms);
      p.on("close", c => { clearTimeout(t); resolve(c === 0); });
      p.on("error", () => { clearTimeout(t); resolve(false); });
    });
  }
  // Measures how loud the music is every second, then picks the stretch (as long as the clip) with the most energy.
  // That is usually the chorus or the drop. Returns the start in seconds (0 if anything goes wrong).
  async function bestMusicStart(file, musicSeconds, clipSeconds, dir) {
    try {
      const len = Math.ceil(clipSeconds);
      if (!(musicSeconds > clipSeconds + 3)) return 0;
      const rep = path.join(dir, "level.txt");
      const ok = await runQuiet("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-af", "aresample=8000,asetnsamples=n=8000:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=" + rep, "-f", "null", "-"], 90000);
      if (!ok || !fs.existsSync(rep)) return 0;
      const e = fs.readFileSync(rep, "utf8").split("\n").filter(l => l.startsWith("lavfi.astats")).map(l => { const v = parseFloat(l.split("=")[1]); return Number.isFinite(v) ? Math.pow(10, v / 10) : 0; });
      if (e.length < len + 3) return 0;
      const maxStart = Math.max(0, Math.floor(Math.min(e.length, musicSeconds) - clipSeconds));
      let sum = 0; for (let i = 0; i < len; i++) sum += e[i];
      let best = sum, at = 0;
      for (let st = 1; st <= maxStart; st++) { sum += e[st + len - 1] - e[st - 1]; if (sum > best * 1.03) { best = sum; at = st; } }
      return at;
    } catch { return 0; }
  }

  // ---- Making the clip ----
  async function runPhotos(body, report) {
    const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
    if (!items.length) throw new HttpError("Add at least one photo.", 400);
    let [W, H] = fx.SIZES[body.size] || fx.SIZES.vertical;
    const original = body.size === "original";
    const opt = cleanFx(body.fx);
    const look = fx.pick(fx.LOOK_BY, "look", fx.canonLook(String(body.look || "")), ""), strength = String(body.strength || "");
    const mp = fx.motionPair(String(body.motion || "zoomin"), opt.effect !== "none" ? opt.effect : body.effect);
    const motion = mp.motion, effect = mp.effect !== "none" ? mp.effect : opt.effect;
    const defTrans = fx.resolveTrans(String(body.transition || "fade"), 0) === "mix" ? "mix" : (fx.canonTrans(String(body.transition || "fade")) || "fade");
    const capStyle = fx.CAP_BY[body.captionStyle] ? body.captionStyle : "bold", capPos = fx.CAPTION_POS[body.captionPos] ? body.captionPos : "bottom";
    let cw = W, ch = H, fo = { x: 0, y: 0, color: "white" };
    const ev2 = n => Math.max(2, Math.round(n / 2) * 2);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "photo-"));
    try {
      // 1. Get every file
      report(1, "Getting your photos");
      const segs = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i], isVideo = it.type === "video", f = path.join(dir, "item" + i);
        await fetchR2(it.url, f, isVideo ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES, isVideo ? "video" : "photo");
        const info = await probe(f);
        if (!info.video) throw new HttpError((isVideo ? "Video " : "Photo ") + (i + 1) + " could not be read. Please choose it again (a jpg or png photo works best).", 400);
        let file = f;
        if (!isVideo) { file = f + "." + sniffExt(f); fs.renameSync(f, file); }
        const S = Math.max(0.5, Math.min(8, Number(it.seconds) || Number(body.seconds) || 3));
        segs.push({ kind: isVideo ? "video" : "photo", file, S, text: clean(it.caption, 90, (fx.CAP_BY[capStyle] || {}).upper), dur: info.duration, trans: fx.canonTrans(String(it.transition || "")) });
        report(1 + (i + 1) / items.length * 8, "Getting your photos");
      }
      // Original size: use the shape of the first photo or video (as it appears on screen, after any rotation)
      if (original) {
        const first = segs[0], png = path.join(dir, "first.png");
        try {
          await ffmpeg(["-y", "-hide_banner", "-loglevel", "error", "-i", first.file, "-frames:v", "1", "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease", png]);
          const pi = await probe(png);
          if (pi.w && pi.h) { W = ev2(pi.w); H = ev2(pi.h); }
          else { [W, H] = fx.SIZES.vertical; }
        } catch { [W, H] = fx.SIZES.vertical; }
        cw = W; ch = H;
      }
      // The content area (smaller than the screen when there is a frame)
      const m = Math.min(W, H);
      if (opt.frame === "white") { const b = ev2(m * 0.05); cw = W - 2 * b; ch = H - 2 * b; fo = { x: b, y: b, color: "white" }; }
      else if (opt.frame === "polaroid") { const b = ev2(m * 0.055), bb = ev2(m * 0.2); cw = W - 2 * b; ch = H - b - bb; fo = { x: b, y: b, color: "0xF4F1EA" }; }
      else if (opt.frame === "film") { const sw = ev2(W * 0.11); cw = W - 2 * sw; ch = H; fo = { x: sw, y: 0, color: "black", strip: sw }; }
      cw = ev2(cw); ch = ev2(ch);
      // Group photos into collages, or label pairs before and after
      let list = segs;
      if (opt.collage === "two" || opt.collage === "three" || opt.collage === "ba") {
        const per = opt.collage === "three" ? 3 : 2;
        list = [];
        for (let i = 0; i < segs.length;) {
          const grp = [];
          while (grp.length < per && i + grp.length < segs.length && segs[i + grp.length].kind === "photo") grp.push(segs[i + grp.length]);
          if (grp.length >= 2 && opt.collage !== "ba") { list.push({ kind: "collage", members: grp, S: grp[0].S, text: grp.map(g => g.text).find(Boolean) || "", trans: grp[0].trans }); i += grp.length; }
          else if (grp.length === 2 && opt.collage === "ba") { grp[0].label = "BEFORE"; grp[1].label = "AFTER"; list.push(grp[0], grp[1]); i += 2; }
          else { list.push(segs[i]); i += 1; }
        }
      }
      const closing = body.closing && (clean(body.closing.name, 60) || clean(body.closing.line, 80) || clean(body.closing.contact, 80)) ? body.closing : null;
      const photoFiles = segs.filter(s => s.kind === "photo");
      const content = list.length;
      if (closing) list.push({ kind: "closing", file: photoFiles.length ? photoFiles[photoFiles.length - 1].file : null, S: CLOSING_SECONDS, text: "" });
      const total = list.reduce((t, s) => t + s.S, 0);
      if (total > MAX_TOTAL) throw new HttpError("That is " + Math.round(total) + " seconds. A photo clip can be " + MAX_TOTAL + " seconds at most. Use fewer photos or fewer seconds each.", 400);

      // 2. Logo, music, voice
      const extra = {};
      if (body.logoUrl) { extra.logo = path.join(dir, "logo.bin"); await fetchR2(body.logoUrl, extra.logo, 3 * 1024 * 1024, "logo"); }
      if (body.musicUrl) { extra.music = path.join(dir, "music.bin"); await fetchR2(body.musicUrl, extra.music, 25 * 1024 * 1024, "music"); }
      if (body.voiceUrl) { extra.voice = path.join(dir, "voice.bin"); await fetchR2(body.voiceUrl, extra.voice, 25 * 1024 * 1024, "voice recording"); }
      let musicFrom = 0, musicLoop = true;
      if (extra.music) {
        const mi = await probe(extra.music);
        if (mi.duration > total + 3) { musicLoop = false; if (opt.musicStart === "best") { report(10, "Finding the best part of your music"); musicFrom = await bestMusicStart(extra.music, mi.duration, total, dir); } }
      }
      report(11, "Building your clip");

      // 3. The filter graph
      const joins = list.length - 1;
      const ids = []; for (let k = 0; k < joins; k++) ids.push(list[k + 1].trans || defTrans);
      const plan = joins ? fx.joinPlan(ids, list.map(s => s.S), 1.7) : [];
      const args = ["-y", "-hide_banner", "-loglevel", "error"];
      let n = 0;
      const g = [];
      const addLoop = (file, L) => { args.push("-loop", "1", "-framerate", String(FPS), "-t", L, "-i", file); return n++; };
      const videoMove = fx.MOTION_BY[motion] && fx.MOTION_BY[motion].video ? (motion === "auto" ? "zoomin" : motion) : "none";
      list.forEach((s, i) => {
        const L = (s.S + (plan[i] ? plan[i].d : 0.1)).toFixed(3);
        const tag = "s" + i;
        // "Fit" shows the whole picture over a blurred copy of itself; "Fill" crops it to fill the screen
        const fitIn = (idx, w, h) => "[" + idx + ":v]split=2[" + tag + "A][" + tag + "B];[" + tag + "A]scale=" + w + ":" + h + ":force_original_aspect_ratio=increase,crop=" + w + ":" + h + ",scale=" + Math.round(w / 4) + ":" + Math.round(h / 4) + ",gblur=sigma=6,scale=" + w + ":" + h + ",eq=brightness=-0.12[" + tag + "G];[" + tag + "B]scale=" + w + ":" + h + ":force_original_aspect_ratio=decrease[" + tag + "F];[" + tag + "G][" + tag + "F]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2,setsar=1,format=yuv420p";
        const fit = body.fit === "fit" && s.kind !== "closing" && s.kind !== "collage";
        const cover = (idx, w, h) => "[" + idx + ":v]scale=" + w + ":" + h + ":force_original_aspect_ratio=increase,crop=" + w + ":" + h + ",setsar=1,format=yuv420p";
        if (s.kind === "video") {
          args.push("-t", L, "-i", s.file); const idx = n++;
          const pre = fit ? fitIn(idx, cw, ch) : cover(idx, cw, ch);
          g.push(pre + ",fps=" + FPS + ",tpad=stop_mode=clone:stop_duration=" + L + ",trim=duration=" + L + ",setpts=PTS-STARTPTS,format=yuv420p[" + tag + "m]");
          g.push(fx.videoMotion(videoMove, s.S, cw, ch, tag + "m", tag + "z", tag, strength));
        } else if (s.kind === "closing" && !s.file) {
          args.push("-f", "lavfi", "-i", "color=c=0x0e1d38:s=" + cw + "x" + ch + ":r=" + FPS + ":d=" + L); const idx = n++;
          g.push("[" + idx + ":v]format=yuv420p,setsar=1[" + tag + "z]");
        } else if (s.kind === "collage") {
          const mcount = s.members.length, rows = ch >= cw, cell = rows ? [cw, ev2(Math.floor(ch / mcount))] : [ev2(Math.floor(cw / mcount)), ch];
          s.members.forEach((mb, j) => {
            const idx = addLoop(mb.file, L), ct = tag + "c" + j;
            g.push(cover(idx, 2 * cell[0], 2 * cell[1]) + "[" + ct + "b]");
            g.push(fx.stillMotion(motion, i + j, s.S + (plan[i] ? plan[i].d : 0.1), cell[0], cell[1], FPS, ct + "b", ct + "z", ct, strength));
          });
          const stack = s.members.map((_, j) => "[" + tag + "c" + j + "z]").join("") + (rows ? "vstack" : "hstack") + "=inputs=" + mcount;
          let seps = "";
          for (let j = 1; j < mcount; j++) seps += "," + (rows ? "drawbox=x=0:y=" + (cell[1] * j - 2) + ":w=iw:h=4:color=black:t=fill" : "drawbox=x=" + (cell[0] * j - 2) + ":y=0:w=4:h=ih:color=black:t=fill");
          g.push(stack + (rows ? ",pad=" + cw + ":" + ch + ":0:0:color=black" : ",pad=" + cw + ":" + ch + ":0:0:color=black") + seps + "[" + tag + "z]");
        } else {
          const idx = addLoop(s.file, L);
          g.push((fit ? fitIn(idx, 2 * cw, 2 * ch) : cover(idx, 2 * cw, 2 * ch)) + "[" + tag + "b]");
          g.push(fx.stillMotion(s.kind === "closing" ? "zoomin" : motion, i, s.S + (plan[i] ? plan[i].d : 0.1), cw, ch, FPS, tag + "b", tag + (s.kind === "closing" ? "y" : "z"), tag, strength));
          if (s.kind === "closing") g.push("[" + tag + "y]gblur=sigma=14,eq=brightness=-0.3:saturation=0.9[" + tag + "z]");
        }
        // Extra effect, then the colour look
        const eff = s.kind === "closing" ? "none" : effect;
        g.push(fx.lightFx(eff, s.S, cw, ch, tag + "z", tag + "e", tag + "f", strength));
        g.push(look ? fx.lookGraph(look, strength, tag + "e", tag + "l", tag + "k") : "[" + tag + "e]null[" + tag + "l]");
        g.push("[" + tag + "l]format=yuv420p,fps=" + FPS + ",settb=AVTB,setpts=PTS-STARTPTS[v" + i + "]");
      });
      // Join them, with each joint's own transition
      let last = "x";
      if (list.length === 1) g.push("[v0]null[x]");
      else g.push(...fx.joinGraph(list.map((_, i) => "v" + i), list.map((s, i) => s.S + (plan[i] ? plan[i].d : 0.1)), plan, "x", cw, ch, "jn").g);
      // The frame around everything
      if (opt.frame !== "none") {
        g.push("[x]pad=" + W + ":" + H + ":" + fo.x + ":" + fo.y + ":color=" + fo.color + "[fr]"); last = "fr";
        if (fo.strip) {
          const sw = fo.strip, pitch = ev2(sw * 1.0), hole = "if(lt(abs(X-W/2),W*0.24)*lt(mod(Y+" + Math.round(pitch / 2) + "," + pitch + "),P*0.5),235,18)".replace(/P/g, String(pitch));
          g.push("color=c=black:s=" + sw + "x" + H + ":r=" + FPS + ":d=" + (total + 1).toFixed(2) + ",format=gray,geq=lum='" + hole + "',format=yuv420p,split=2[st1][st2]");
          g.push("[fr][st1]overlay=0:0:shortest=1[fa]", "[fa][st2]overlay=" + (W - sw) + ":0:shortest=1[fb]"); last = "fb";
        }
      }
      // Text: captions, opening title, closing card, corner tag, counter
      const events = [];
      let at = 0, shown = 0;
      const titleText = clean(body.title, 70, (fx.CAP_BY[capStyle] || {}).upper);
      list.forEach((s, i) => {
        const dEnd = plan[i] ? plan[i].d : 0.1;
        if (s.kind === "closing") {
          const c = body.closing, lines = [];
          if (clean(c.name, 60)) lines.push("{\\fs" + Math.round(Math.min(W, H) * 0.095) + "\\b1}" + clean(c.name, 60, false) + "{\\b0\\fs" + Math.round(Math.min(W, H) * 0.062) + "}");
          if (clean(c.line, 80)) lines.push(clean(c.line, 80, false));
          if (clean(c.contact, 80)) lines.push("{\\fs" + Math.round(Math.min(W, H) * 0.05) + "}" + clean(c.contact, 80, false));
          events.push({ start: at + 0.2, end: at + s.S + dEnd, style: "Card", text: lines.join("\\N\\N") });
        } else {
          shown++;
          if (s.text) {
            const start = i === 0 && titleText ? at + 3 : at + Math.min(0.3, s.S * 0.2);
            events.push({ start, end: at + s.S - Math.min(0.1, s.S * 0.1), style: "Cap", text: s.text });
          }
          if (opt.counter === "number") events.push({ start: at + 0.05, end: at + s.S, style: "Count", text: shown + "/" + content });
          const lab = s.label || (s.members && s.members[0] && s.members[0].label);
          if (lab) events.push({ start: at + 0.05, end: at + s.S, style: "Lab", text: lab });
        }
        at += s.S;
      });
      if (titleText) events.push({ start: 0.2, end: Math.min(2.9, list[0].S + (plan[0] ? plan[0].d : 0.1) - 0.1), style: "Title", text: titleText });
      if (opt.tagText) events.push({ start: 0.1, end: total, style: "Tag", text: opt.tagText });
      if (events.length) {
        const ass = path.join(dir, "text.ass");
        writeAss(ass, W, H, capStyle, capPos, events, opt.anim, opt.tagPos);
        g.push("[" + last + "]ass=" + ass + "[t]"); last = "t";
      }
      if (opt.counter === "bar") {
        args.push("-f", "lavfi", "-i", "color=c=0xFFC400:s=" + W + "x" + Math.max(6, Math.round(H * 0.008)) + ":r=" + FPS + ":d=" + (total + 1).toFixed(2)); const bi = n++;
        g.push("[" + last + "][" + bi + ":v]overlay=x='-W+W*t/" + total.toFixed(2) + "':y=0:eof_action=pass[bar]"); last = "bar";
      }
      if (extra.logo) {
        args.push("-i", extra.logo); const li = n++;
        const w = Math.round(W * (LOGO_PCT[body.logoSize] || LOGO_PCT.medium));
        g.push("[" + li + ":v]scale=" + w + ":-1[lg]", "[" + last + "][lg]overlay=" + (LOGO_POS[body.logoPos] || LOGO_POS.br) + "[o]"); last = "o";
      }
      g.push(fx.openingGraph(opt.opening, last, "op", W));
      g.push(fx.endingGraph(opt.ending, total, "op", "vout", W));
      // Sound: music, voice and the transition sounds
      const T = total.toFixed(2), vol = MUSIC_VOL[body.musicVol] || MUSIC_VOL.low;
      const sound = [], mix = [];
      if (extra.music) {
        if (musicLoop) args.push("-stream_loop", "-1", "-i", extra.music); else args.push("-ss", musicFrom.toFixed(2), "-i", extra.music);
        const mi = n++;
        sound.push("[" + mi + ":a]aresample=44100,aformat=channel_layouts=stereo,volume=" + (extra.voice ? vol * 0.5 : Math.min(1, vol * 1.2)).toFixed(3) + ",atrim=0:" + T + ",asetpts=PTS-STARTPTS" + (musicFrom > 0 ? ",afade=t=in:d=0.8" : "") + "[am]");
        mix.push("[am]");
      }
      if (extra.voice) { args.push("-i", extra.voice); const vi = n++; sound.push("[" + vi + ":a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:" + T + ",asetpts=PTS-STARTPTS[av]"); mix.push("[av]"); }
      if (opt.sounds && plan.length) {
        const sg = fx.soundGraph(plan, "sfx0");
        if (sg) { sound.push(...sg); sound.push("[sfx0]apad=whole_dur=" + T + ",atrim=0:" + T + ",asetpts=PTS-STARTPTS[sfx]"); mix.push("[sfx]"); }
      }
      let amap;
      if (mix.length > 1) { sound.push(mix.join("") + "amix=inputs=" + mix.length + ":duration=longest:normalize=0[amix]"); amap = "amix"; }
      else if (mix.length === 1) amap = mix[0].slice(1, -1);
      else { args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"); const ni = n++; sound.push("[" + ni + ":a]atrim=0:" + T + ",asetpts=PTS-STARTPTS[an]"); amap = "an"; }
      if (extra.music) sound.push("[" + amap + "]afade=t=out:st=" + Math.max(0, total - 1.5).toFixed(2) + ":d=1.5[aout]"); else sound.push("[" + amap + "]anull[aout]");
      const script = path.join(dir, "graph.txt");
      fs.writeFileSync(script, g.concat(sound).join(";\n"));
      const out = path.join(dir, "clip.mp4");
      args.push("-filter_complex_script", script, "-map", "[vout]", "-map", "[aout]", "-t", T,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", "-r", String(FPS),
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", "-movflags", "+faststart", out);
      report(12, "Making your clip");
      await ffmpeg(args, total, f => report(12 + f * 86, "Making your clip"));
      return { dir, out };
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  }

  // ---- The AI storyboard ----
  const idsOf = list => list.map(x => x.id);
  function cleanStory(raw, n) {
    let j;
    try { j = JSON.parse(raw); } catch { const m = String(raw).match(/\{[\s\S]*\}/); try { j = m && JSON.parse(m[0]); } catch { j = null; } }
    if (!j || typeof j !== "object") throw new HttpError("The AI answer could not be read. Try again.", 502);
    const seen = new Set(), order = [];
    for (const v of Array.isArray(j.order) ? j.order : []) { const k = Math.round(Number(v)) - 1; if (k >= 0 && k < n && !seen.has(k)) { seen.add(k); order.push(k); } }
    for (let k = 0; k < n; k++) if (!seen.has(k)) order.push(k);
    const caps = Array.isArray(j.captions) ? j.captions : [];
    const captions = order.map((_, i) => clean(caps[i], 80, false));
    const one = (map, v, d) => (map[v] ? v : d);
    const sec = Math.max(2, Math.min(5, Number(j.secondsPerItem) || 3));
    return {
      order, captions,
      title: clean(j.title, 60, false), closingLine: clean(j.closing && j.closing.line, 70, false),
      look: fx.canonLook(String(j.look || "")) || "fresh", strength: ["light", "normal", "strong"].includes(j.strength) ? j.strength : "",
      transition: fx.canonTrans(String(j.transition || "")) || "mix", motion: one(fx.MOTION_BY, fx.canonMotion(String(j.motion || "")), "auto"),
      effect: one(fx.EFFECT_BY, String(j.effect || ""), "none"), captionStyle: one(fx.CAP_BY, j.captionStyle, "bold"),
      seconds: Math.round(sec * 2) / 2,
      summary: clean(j.summary, 300, false),
      tags: (Array.isArray(j.tags) ? j.tags : []).map(t => String(t).replace(/[^\p{L}\p{N}_]/gu, "")).filter(Boolean).slice(0, 8)
    };
  }

  async function thumb(src, dest, isVideo) {
    await ffmpeg(["-y", "-hide_banner", "-loglevel", "error", ...(isVideo ? ["-ss", "0.5"] : []), "-i", src, "-frames:v", "1", "-vf", "scale='min(512,iw)':-2", "-q:v", "5", dest]);
  }

  async function runStory(body, report) {
    const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
    if (!items.length) throw new HttpError("Add at least one photo.", 400);
    const description = clean(body.description, 600, false);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
    try {
      report(2, "Looking at your photos");
      const parts = [];
      for (let i = 0; i < items.length; i++) {
        const isVideo = items[i].type === "video", f = path.join(dir, "in" + i), t = path.join(dir, "t" + i + ".jpg");
        await fetchR2(items[i].url, f, isVideo ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES, isVideo ? "video" : "photo");
        try { await thumb(f, t, isVideo); } catch { throw new HttpError((isVideo ? "Video " : "Photo ") + (i + 1) + " could not be read. Please choose it again.", 400); }
        parts.push({ text: (isVideo ? "Video " : "Photo ") + (i + 1) + ":" });
        parts.push({ inline_data: { mime_type: "image/jpeg", data: fs.readFileSync(t).toString("base64") } });
        report(2 + (i + 1) / items.length * 40, "Looking at your photos");
      }
      const menu = (list, withDesc) => list.map(x => x.id + (withDesc ? " (" + x.name + ")" : "")).join(", ");
      parts.push({ text:
        "You are a social media video editor. Above are " + items.length + " photos or videos from the user, in the order they were added. " +
        "The user wants a short clip. Their description: \"" + (description || "No description. Choose a sensible, attractive style.") + "\". " +
        (clean(body.businessName, 60) ? "The business or person is called " + clean(body.businessName, 60) + ". " : "") +
        "Reply with only a JSON object: {\"order\":[the numbers 1 to " + items.length + " each exactly once, in the best order to tell the story],\"captions\":[one short on-screen caption per item in YOUR chosen order, at most 7 words, or an empty string when none is needed],\"title\":a hook of at most 6 words shown at the start, or empty,\"closing\":{\"line\":a short call to action of at most 6 words},\"look\":one of [" + menu(fx.LOOKS) + "],\"strength\":light or normal or strong,\"transition\":one of [" + menu(fx.TRANSITIONS) + "],\"motion\":one of [" + menu(fx.MOTIONS) + "],\"effect\":one of [" + menu(fx.EFFECTS) + "],\"captionStyle\":one of [" + menu(fx.CAPTION_STYLES) + "],\"secondsPerItem\":a number from 2 to 5,\"summary\":one or two sentences to use as the post caption,\"tags\":[3 to 6 hashtag words without #]}. " +
        "Match the mood of the description when choosing look, transition and motion (for example calm and warm for a wedding, bold and fast for a sale). Describe only what is really visible. Write in the language of the description, or English if there is none." });
      report(45, "Writing your captions");
      const raw = await gemini(parts);
      report(95, "Writing your captions");
      return cleanStory(raw, items.length);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  return { runPhotos, runStory, cleanStory, probe, bestMusicStart, MAX_ITEMS, MAX_TOTAL };
};
