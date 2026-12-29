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

  // ---- Text on the clip: an ASS subtitle file (captions, opening title, closing card) ----
  function assTime(t) {
    t = Math.max(0, t);
    return Math.floor(t / 3600) + ":" + String(Math.floor((t % 3600) / 60)).padStart(2, "0") + ":" + (t % 60).toFixed(2).padStart(5, "0");
  }
  const clean = (s, max, upper) => { let t = String(s || "").replace(/[{}\\]/g, "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max); return upper ? t.toUpperCase() : t; };
  const rgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "")); return m ? "&H00" + m[1].slice(4, 6) + m[1].slice(2, 4) + m[1].slice(0, 2) : "&H00FFFFFF"; };

  function writeAss(file, W, H, styleId, posId, events) {
    const st = fx.CAP_BY[styleId] || fx.CAP_BY.bold, align = fx.CAPTION_POS[posId] || 2;
    const base = Math.round(Math.min(W, H) * 0.068), size = Math.round(base * st.size);
    const marginV = align === 2 ? Math.round(H * (H > W ? 0.17 : 0.1)) : align === 8 ? Math.round(H * (H > W ? 0.12 : 0.08)) : 20;
    const style = (name, fontSize, al, mv) => "Style: " + name + "," + st.font + "," + fontSize + ",&H00FFFFFF,&H00FFFFFF," + (st.box ? "&H99000000" : "&H00000000") + ",&H78000000," + st.bold + "," + st.italic + ",0,0,100,100,0,0," + (st.box ? 3 : 1) + "," + (st.box ? 12 : st.outline) + "," + (st.box ? 0 : 1) + "," + al + ",50,50," + mv + ",1\n";
    let out = "[Script Info]\nScriptType: v4.00+\nPlayResX: " + W + "\nPlayResY: " + H + "\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n";
    out += style("Cap", size, align, marginV) + style("Title", Math.round(size * 1.45), 5, 20) + style("Card", Math.round(size * 1.1), 5, 20) + "\n";
    out += "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
    for (const e of events) {
      if (!(e.end - e.start >= 0.5) || !e.text) continue;
      out += "Dialogue: 0," + assTime(e.start) + "," + assTime(e.end) + "," + e.style + ",,0,0,0,," + "{\\fad(300,250)}" + e.text + "\n";
    }
    fs.writeFileSync(file, out);
  }

  // ---- Making the clip ----
  async function runPhotos(body, report) {
    const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
    if (!items.length) throw new HttpError("Add at least one photo.", 400);
    const [W, H] = fx.SIZES[body.size] || fx.SIZES.vertical;
    const look = fx.pick(fx.LOOK_BY, "look", String(body.look || ""), ""), strength = String(body.strength || "");
    const motion = fx.pick(fx.MOTION_BY, "motion", String(body.motion || "zoomin"), "zoomin");
    const transId = fx.pick(fx.TRANS_BY, "transition", String(body.transition || "fade"), "fade");
    const capStyle = fx.CAP_BY[body.captionStyle] ? body.captionStyle : "bold", capPos = fx.CAPTION_POS[body.captionPos] ? body.captionPos : "bottom";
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
        const S = Math.max(1.5, Math.min(8, Number(it.seconds) || Number(body.seconds) || 3));
        segs.push({ kind: isVideo ? "video" : "photo", file, S, text: clean(it.caption, 90, (fx.CAP_BY[capStyle] || {}).upper), dur: info.duration });
        report(1 + (i + 1) / items.length * 8, "Getting your photos");
      }
      const closing = body.closing && (clean(body.closing.name, 60) || clean(body.closing.line, 80) || clean(body.closing.contact, 80)) ? body.closing : null;
      const photoFiles = segs.filter(s => s.kind === "photo");
      if (closing) segs.push({ kind: "closing", file: photoFiles.length ? photoFiles[photoFiles.length - 1].file : null, S: CLOSING_SECONDS, text: "" });
      const total = segs.reduce((t, s) => t + s.S, 0);
      if (total > MAX_TOTAL) throw new HttpError("That is " + Math.round(total) + " seconds. A photo clip can be " + MAX_TOTAL + " seconds at most. Use fewer photos or fewer seconds each.", 400);

      // 2. Logo, music, voice
      const extra = {};
      if (body.logoUrl) { extra.logo = path.join(dir, "logo.bin"); await fetchR2(body.logoUrl, extra.logo, 3 * 1024 * 1024, "logo"); }
      if (body.musicUrl) { extra.music = path.join(dir, "music.bin"); await fetchR2(body.musicUrl, extra.music, 25 * 1024 * 1024, "music"); }
      if (body.voiceUrl) { extra.voice = path.join(dir, "voice.bin"); await fetchR2(body.voiceUrl, extra.voice, 25 * 1024 * 1024, "voice recording"); }
      report(10, "Building your clip");

      // 3. The filter graph
      const joins = segs.length - 1;
      const cut = fx.TRANS_BY[transId].x === null || joins === 0;
      const minS = Math.min(...segs.map(s => s.S));
      const D = cut ? 0 : Math.max(0.25, Math.min(0.7, minS * 0.35));
      const args = ["-y", "-hide_banner", "-loglevel", "error"];
      let n = 0;
      const g = [];
      segs.forEach((s, i) => {
        const L = (s.S + D).toFixed(3);
        if (s.kind === "video") args.push("-t", L, "-i", s.file);
        else if (s.file) args.push("-loop", "1", "-framerate", String(FPS), "-t", L, "-i", s.file);
        else args.push("-f", "lavfi", "-i", "color=c=0x0e1d38:s=" + W + "x" + H + ":r=" + FPS + ":d=" + L);
        n++;
        const tag = "s" + i;
        // "Fit" shows the whole picture over a blurred copy of itself; "Fill" crops it to fill the screen
        const fitIn = (k, w, h) => "[" + i + ":v]split=2[" + tag + "A][" + tag + "B];[" + tag + "A]scale=" + w + ":" + h + ":force_original_aspect_ratio=increase,crop=" + w + ":" + h + ",scale=" + Math.round(w / 4) + ":" + Math.round(h / 4) + ",gblur=sigma=6,scale=" + w + ":" + h + ",eq=brightness=-0.12[" + tag + "G];[" + tag + "B]scale=" + w + ":" + h + ":force_original_aspect_ratio=decrease[" + tag + "F];[" + tag + "G][" + tag + "F]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2,setsar=1,format=yuv420p";
        const fit = body.fit === "fit" && s.kind !== "closing";
        if (s.kind === "video") {
          const pre = fit ? fitIn(0, W, H) : "[" + i + ":v]scale=" + W + ":" + H + ":force_original_aspect_ratio=increase,crop=" + W + ":" + H + ",setsar=1";
          g.push(pre + ",fps=" + FPS + ",tpad=stop_mode=clone:stop_duration=" + L + ",trim=duration=" + L + ",setpts=PTS-STARTPTS,format=yuv420p[" + tag + "m]");
        } else if (!s.file) {
          g.push("[" + i + ":v]format=yuv420p,setsar=1[" + tag + "m]");
        } else {
          g.push(fit ? fitIn(0, 2 * W, 2 * H) + "[" + tag + "b]" : "[" + i + ":v]scale=" + 2 * W + ":" + 2 * H + ":force_original_aspect_ratio=increase,crop=" + 2 * W + ":" + 2 * H + ",setsar=1,format=yuv420p[" + tag + "b]");
          g.push(fx.stillMotion(s.kind === "closing" ? "zoomin" : motion, i, s.S + D, W, H, FPS, tag + "b", tag + "z", tag));
          if (s.kind === "closing") g.push("[" + tag + "z]gblur=sigma=14,eq=brightness=-0.3:saturation=0.9[" + tag + "m]");
          else g.push("[" + tag + "z]null[" + tag + "m]");
        }
        g.push(look ? fx.lookGraph(look, strength, tag + "m", tag + "l", tag + "k") : "[" + tag + "m]null[" + tag + "l]");
        g.push("[" + tag + "l]format=yuv420p,fps=" + FPS + ",settb=AVTB,setpts=PTS-STARTPTS[v" + i + "]");
      });
      // Join them
      if (segs.length === 1) g.push("[v0]null[x]");
      else if (cut) g.push(segs.map((s, i) => "[v" + i + "]").join("") + "concat=n=" + segs.length + ":v=1:a=0[x]");
      else {
        let prev = "v0", off = 0;
        for (let k = 0; k < joins; k++) {
          off += segs[k].S;
          const out = k === joins - 1 ? "x" : "j" + k;
          g.push("[" + prev + "][v" + (k + 1) + "]xfade=transition=" + fx.transitionFor(transId, k) + ":duration=" + D.toFixed(3) + ":offset=" + off.toFixed(3) + "[" + out + "]");
          prev = out;
        }
      }
      // Text: captions, opening title, closing card
      const events = [];
      let at = 0;
      const titleText = clean(body.title, 70, (fx.CAP_BY[capStyle] || {}).upper);
      segs.forEach((s, i) => {
        if (s.kind === "closing") {
          const c = body.closing, lines = [];
          if (clean(c.name, 60)) lines.push("{\\fs" + Math.round(Math.min(W, H) * 0.095) + "\\b1}" + clean(c.name, 60, false) + "{\\b0\\fs" + Math.round(Math.min(W, H) * 0.062) + "}");
          if (clean(c.line, 80)) lines.push(clean(c.line, 80, false));
          if (clean(c.contact, 80)) lines.push("{\\fs" + Math.round(Math.min(W, H) * 0.05) + "}" + clean(c.contact, 80, false));
          events.push({ start: at + 0.2, end: at + s.S + D, style: "Card", text: lines.join("\\N\\N") });
        } else if (s.text) {
          const start = i === 0 && titleText ? at + 3 : at + 0.3;
          events.push({ start, end: at + s.S - 0.1, style: "Cap", text: s.text });
        }
        at += s.S;
      });
      if (titleText) events.push({ start: 0.2, end: Math.min(2.9, segs[0].S + D - 0.1), style: "Title", text: titleText });
      let last = "x";
      if (events.length) {
        const ass = path.join(dir, "text.ass");
        writeAss(ass, W, H, capStyle, capPos, events);
        g.push("[" + last + "]ass=" + ass + "[t]"); last = "t";
      }
      if (extra.logo) {
        args.push("-i", extra.logo); const li = n++;
        const w = Math.round(W * (LOGO_PCT[body.logoSize] || LOGO_PCT.medium));
        g.push("[" + li + ":v]scale=" + w + ":-1[lg]", "[" + last + "][lg]overlay=" + (LOGO_POS[body.logoPos] || LOGO_POS.br) + "[o]"); last = "o";
      }
      g.push("[" + last + "]fade=t=in:st=0:d=0.3,fade=t=out:st=" + Math.max(0, total - 0.5).toFixed(2) + ":d=0.5[vout]");
      // Sound
      const T = total.toFixed(2), vol = MUSIC_VOL[body.musicVol] || MUSIC_VOL.low;
      const sound = [];
      if (extra.music) { args.push("-stream_loop", "-1", "-i", extra.music); const mi = n++; sound.push("[" + mi + ":a]aresample=44100,aformat=channel_layouts=stereo,volume=" + (extra.voice ? vol * 0.5 : Math.min(1, vol * 1.2)).toFixed(3) + ",atrim=0:" + T + ",asetpts=PTS-STARTPTS[am]"); }
      if (extra.voice) { args.push("-i", extra.voice); const vi = n++; sound.push("[" + vi + ":a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:" + T + ",asetpts=PTS-STARTPTS[av]"); }
      let amap;
      if (extra.music && extra.voice) { sound.push("[am][av]amix=inputs=2:duration=longest:normalize=0[amix]"); amap = "amix"; }
      else if (extra.music) amap = "am"; else if (extra.voice) amap = "av";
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
      look: one(fx.LOOK_BY, j.look, "bright"), strength: ["light", "normal", "strong"].includes(j.strength) ? j.strength : "",
      transition: one(fx.TRANS_BY, j.transition, "fade"), motion: one(fx.MOTION_BY, j.motion, "auto"), captionStyle: one(fx.CAP_BY, j.captionStyle, "bold"),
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
        "Reply with only a JSON object: {\"order\":[the numbers 1 to " + items.length + " each exactly once, in the best order to tell the story],\"captions\":[one short on-screen caption per item in YOUR chosen order, at most 7 words, or an empty string when none is needed],\"title\":a hook of at most 6 words shown at the start, or empty,\"closing\":{\"line\":a short call to action of at most 6 words},\"look\":one of [" + menu(fx.LOOKS) + "],\"strength\":light or normal or strong,\"transition\":one of [" + menu(fx.TRANSITIONS) + "],\"motion\":one of [" + menu(fx.MOTIONS) + "],\"captionStyle\":one of [" + menu(fx.CAPTION_STYLES) + "],\"secondsPerItem\":a number from 2 to 5,\"summary\":one or two sentences to use as the post caption,\"tags\":[3 to 6 hashtag words without #]}. " +
        "Match the mood of the description when choosing look, transition and motion (for example calm and warm for a wedding, bold and fast for a sale). Describe only what is really visible. Write in the language of the description, or English if there is none." });
      report(45, "Writing your captions");
      const raw = await gemini(parts);
      report(95, "Writing your captions");
      return cleanStory(raw, items.length);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  return { runPhotos, runStory, cleanStory, probe, MAX_ITEMS, MAX_TOTAL };
};
