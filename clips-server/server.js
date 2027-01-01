// AUCTIFEX Clips server (W.F 75): cuts a clip from a video at given times.
// No dependencies. Needs ffmpeg (installed by the Dockerfile).
const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");
const { spawn } = require("child_process");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.CLIPS_API_KEY || "";
const MAX_SOURCE_BYTES = 1.5 * 1024 * 1024 * 1024; // 1.5 GB
const MAX_CLIP_SECONDS = 180; // 3 minutes
const MAX_JOBS = 2;
let running = 0;

function json(res, code, body) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function authorised(req) {
  const given = Buffer.from(String(req.headers["x-api-key"] || ""));
  const want = Buffer.from(API_KEY);
  return want.length > 0 && given.length === want.length && crypto.timingSafeEqual(given, want);
}

function privateIp(ip) {
  if (net.isIPv6(ip)) return ip === "::1" || /^(fc|fd|fe80)/i.test(ip) || /^::ffff:/i.test(ip);
  const p = ip.split(".").map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254);
}

// Only public https links; blocks internal addresses
async function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error("That link is not valid."); }
  if (u.protocol !== "https:") throw new Error("Only https links are allowed.");
  const addrs = await dns.lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new Error("That link is not allowed.");
  return u;
}

async function download(rawUrl, dest, hops = 0, onProgress, maxBytes = MAX_SOURCE_BYTES) {
  if (hops > 4) throw new Error("Too many redirects.");
  const u = await checkUrl(rawUrl);
  return new Promise((resolve, reject) => {
    const req = https.get(u, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(download(new URL(res.headers.location, u).toString(), dest, hops + 1, onProgress, maxBytes));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error("Could not download the video (" + res.statusCode + ").")); }
      let size = 0;
      const known = parseInt(res.headers["content-length"], 10) || 0;
      const out = fs.createWriteStream(dest);
      res.on("data", chunk => {
        size += chunk.length;
        if (onProgress) onProgress(known ? Math.min(0.99, size / known) : Math.min(0.9, size / (300 * 1024 * 1024)));
        if (size > maxBytes) { req.destroy(new Error("The file is too large.")); }
      });
      res.pipe(out);
      out.on("finish", () => resolve(size));
      out.on("error", reject);
    });
    req.setTimeout(30000, () => req.destroy(new Error("The download timed out.")));
    req.on("error", reject);
  });
}

// onFrac(0..1) is called as ffmpeg reports how much of `total` seconds it has finished
function ffmpeg(args, total, onFrac) {
  return new Promise((resolve, reject) => {
    const withProgress = typeof onFrac === "function" && total > 0;
    const p = spawn("ffmpeg", withProgress ? ["-progress", "pipe:1", "-nostats", ...args] : args, { stdio: ["ignore", withProgress ? "pipe" : "ignore", "pipe"] });
    if (withProgress) p.stdout.on("data", d => {
      const m = String(d).match(/out_time_(?:us|ms)=(\d+)/g);
      if (m) { const v = parseInt(m[m.length - 1].split("=")[1], 10); if (v >= 0) onFrac(Math.min(1, v / 1e6 / total)); }
    });
    let err = "";
    p.stderr.on("data", d => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => p.kill("SIGKILL"), 10 * 60 * 1000);
    p.on("close", code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error("Cutting failed: " + err.split("\n").slice(-3).join(" "))); });
  });
}

// ---- Getting the video: direct links, or (experimental) YouTube, TikTok, Instagram and similar via yt-dlp ----
const SOCIAL_HOST = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com)$/i;
const CACHE_DIR = path.join(os.tmpdir(), "clips-cache");
const CACHE_MINUTES = 30;
const CACHE_MAX_BYTES = 3 * 1024 * 1024 * 1024;
const inflight = new Map();
fs.mkdirSync(CACHE_DIR, { recursive: true });

function friendlyYtError(text) {
  const t = String(text || "");
  if (/does not pass filter|duration/i.test(t)) return "That video is longer than 60 minutes. Please use a shorter one.";
  if (/File is larger than|max-filesize/i.test(t)) return "That video file is too large.";
  if (/Sign in|login|log in|cookies|bot|429|403|blocked|confirm you/i.test(t)) return "That site blocked the download. This feature is experimental. Please try a Google Drive link or another source.";
  if (/private|unavailable|removed|not available|does not exist|404/i.test(t)) return "That video is private or no longer available.";
  if (/Unsupported URL/i.test(t)) return "That kind of link is not supported.";
  return "Could not get that video from the link. This feature is experimental. Please try a Google Drive link instead.";
}

function runYtDlp(url, dir, onProgress, extra = []) {
  return new Promise((resolve, reject) => {
    const args = [...extra, "--no-playlist", "--no-warnings", "--max-filesize", "1500M", "--match-filters", "duration <= 3600",
      "-f", "bv*[height<=720]+ba/b[height<=720]/b", "--merge-output-format", "mp4",
      "--socket-timeout", "30", "--retries", "2", "--js-runtimes", "node", "--remote-components", "ejs:github",
      "--newline", "--progress-template", "download:%(progress._percent_str)s", "-o", path.join(dir, "dl.%(ext)s"), url];
    const p = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    // yt-dlp downloads video then audio, so the percent runs 0-100 twice; blend both into one bar
    let phase = 0, last = 0;
    p.stdout.on("data", d => {
      for (const m of String(d).matchAll(/(\d+(?:\.\d+)?)%/g)) {
        const pct = parseFloat(m[1]);
        if (pct + 30 < last) phase = Math.min(phase + 1, 1);
        last = pct;
        if (onProgress) onProgress(Math.min(0.99, (phase * 100 + pct) / 200));
      }
    });
    let err = "";
    p.stderr.on("data", d => { err = (err + d).slice(-3000); });
    const timer = setTimeout(() => p.kill("SIGKILL"), 6 * 60 * 1000);
    p.on("error", () => { clearTimeout(timer); reject(new Error("The video downloader is not available on the server.")); });
    p.on("close", code => {
      clearTimeout(timer);
      if (code !== 0) { console.error("yt-dlp failed:", err.slice(-500)); const e = new Error(friendlyYtError(err)); e.raw = err; return reject(e); }
      const f = fs.readdirSync(dir).find(n => n.startsWith("dl."));
      f ? resolve(path.join(dir, f)) : reject(new Error(friendlyYtError(err)));
    });
  });
}

async function fetchInto(rawUrl, dest, onProgress) {
  let u;
  try { u = new URL(rawUrl); } catch { throw new Error("That link is not valid."); }
  if (u.protocol !== "https:") throw new Error("Only https links are allowed.");
  if (SOCIAL_HOST.test(u.hostname)) {
    const tmp = path.dirname(dest);
    let file;
    try { file = await runYtDlp(u.toString(), tmp, onProgress); }
    catch (e) {
      // For YouTube, try three other ways in turn (other player clients often get past the "sign in" check)
      const blocked = /Sign in|bot|confirm you|login|403|429|blocked/i;
      if (!/(^|\.)(youtube\.com|youtu\.be)$/i.test(u.hostname) || !blocked.test(e.raw || "")) throw e;
      const fallbacks = [
        ["--extractor-args", "youtube:player_client=tv_simply,android_vr,web_safari"],
        ["--extractor-args", "youtube:player_client=mweb,tv,web_embedded"],
        ["--extractor-args", "youtube:player_client=ios,android_creator"]
      ];
      let last = e;
      for (const extra of fallbacks) {
        try { file = await runYtDlp(u.toString(), tmp, onProgress, extra); last = null; break; }
        catch (e2) { last = e2; if (!blocked.test(e2.raw || "")) break; }
      }
      if (last) throw last;
    }
    fs.renameSync(file, dest);
    return;
  }
  await download(rawUrl, dest, 0, onProgress);
}

// Downloads once and keeps the file for a while, so finding moments and cutting clips do not fetch the video twice
async function getSource(rawUrl, onProgress) {
  const key = crypto.createHash("sha1").update(String(rawUrl)).digest("hex");
  const dir = path.join(CACHE_DIR, key), file = path.join(dir, "source");
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < CACHE_MINUTES * 60000) {
    fs.utimesSync(file, new Date(), new Date());
    if (onProgress) onProgress(1);
    return file;
  }
  if (inflight.has(key)) { const r = await inflight.get(key); if (onProgress) onProgress(1); return r; }
  const job = (async () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    try { await impl.fetchInto(rawUrl, file, onProgress); if (onProgress) onProgress(1); return file; }
    catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  })();
  inflight.set(key, job);
  try { return await job; } finally { inflight.delete(key); }
}

function cleanCache() {
  try {
    const items = fs.readdirSync(CACHE_DIR).map(n => {
      const d = path.join(CACHE_DIR, n), f = path.join(d, "source");
      let st = null; try { st = fs.statSync(f); } catch {}
      return { d, mtime: st ? st.mtimeMs : 0, size: st ? st.size : 0 };
    });
    const now = Date.now();
    let total = 0;
    for (const it of items) { if (now - it.mtime > CACHE_MINUTES * 60000 && !inflight.size) fs.rmSync(it.d, { recursive: true, force: true }); else total += it.size; }
    if (total > CACHE_MAX_BYTES) {
      for (const it of items.filter(i => fs.existsSync(i.d)).sort((a, b) => a.mtime - b.mtime)) {
        fs.rmSync(it.d, { recursive: true, force: true }); total -= it.size;
        if (total <= CACHE_MAX_BYTES) break;
      }
    }
  } catch {}
}
if (require.main === module) setInterval(cleanCache, 5 * 60000).unref();
const impl = { fetchInto };

function probeSeconds(file) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
    let o = "";
    p.stdout.on("data", d => { o += d; });
    p.on("close", () => { const n = parseFloat(o); n > 0 ? resolve(n) : reject(new Error("That file does not look like a video.")); });
  });
}

const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";
const GEMINI_BASE = process.env.GEMINI_BASE || "https://generativelanguage.googleapis.com";
const GEMINI_FALLBACKS = (process.env.GEMINI_FALLBACKS || "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",").map(x => x.trim()).filter(Boolean);
const MAX_SOURCE_SECONDS = 60 * 60;

function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

// Finds quiet gaps so clips can start and end between sentences, not in the middle of one
function detectSilences(file) {
  return new Promise(resolve => {
    const p = spawn("ffmpeg", ["-i", file, "-af", "silencedetect=noise=-32dB:d=0.35", "-f", "null", "-"], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", d => { err += d; });
    p.on("error", () => resolve([]));
    p.on("close", () => {
      const out = []; let cur = null;
      for (const line of err.split("\n")) {
        const a = line.match(/silence_start: (-?[\d.]+)/), b = line.match(/silence_end: ([\d.]+)/);
        if (a) cur = Math.max(0, parseFloat(a[1]));
        if (b && cur !== null) { out.push({ start: cur, end: parseFloat(b[1]) }); cur = null; }
      }
      resolve(out);
    });
  });
}

function snapStart(t, sil) { // move the start to just before speech begins
  let best = null;
  for (const s of sil) { const d = Math.abs(s.end - t); if (d <= 2 && (!best || d < best.d)) best = { d, v: s.end }; }
  return best ? Math.max(0, best.v - 0.15) : t;
}
function snapEnd(t, sil, duration) { // move the end to just after a sentence finishes
  let best = null;
  for (const s of sil) { const d = Math.abs(s.start - t); if (d <= 2 && (!best || d < best.d)) best = { d, v: s.start }; }
  return Math.min(duration, best ? best.v + 0.3 : t);
}

function cleanLines(list, start, end) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const l of list.slice(0, 120)) {
    let a = Number(l.start), b = Number(l.end);
    const text = String(l.text || "").replace(/[\r\n]+/g, " ").trim().slice(0, 90);
    if (!text || !(a >= 0) || !(b > a)) continue;
    if (b <= start || a >= end) continue;
    out.push({ start: Math.max(a, start), end: Math.min(b, end), text });
  }
  return out.slice(0, 60);
}

// Turns the model's answer into safe, sorted, non-overlapping moments
function cleanMoments(raw, duration, count, maxLen, sil = []) {
  let list;
  try { list = JSON.parse(raw); } catch { const m = String(raw).match(/\[[\s\S]*\]/); try { list = m && JSON.parse(m[0]); } catch { list = null; } }
  if (list && !Array.isArray(list) && Array.isArray(list.moments)) list = list.moments;
  if (!Array.isArray(list)) throw new Error("The AI answer could not be read. Try again.");
  const out = [];
  for (const m of list) {
    let start = Number(m.start), end = Number(m.end);
    if (!(start >= 0) || !(end > start) || start >= duration) continue;
    start = snapStart(start, sil); end = snapEnd(Math.min(end, duration), sil, duration);
    end = Math.min(end, duration, start + maxLen);
    if (end - start < 8) continue;
    if (out.some(o => start < o.end && end > o.start)) continue;
    out.push({
      start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10,
      os: Math.round(start * 10) / 10, oe: Math.round(end * 10) / 10, // what the AI wrote subtitles for
      lines: cleanLines(m.lines, start, end),
      title: String(m.title || "").slice(0, 90),
      summary: String(m.summary || "").slice(0, 300),
      tags: (Array.isArray(m.tags) ? m.tags : []).map(t => String(t).replace(/[^\p{L}\p{N}_]/gu, "")).filter(Boolean).slice(0, 8),
      score: Math.max(0, Math.min(10, Number(m.score) || 0))
    });
  }
  out.sort((a, b) => b.score - a.score);
  const kept = out.slice(0, count).sort((a, b) => a.start - b.start);
  // The chosen length is the target: a clip that came out short grows toward it, but never into the next clip
  kept.forEach((m, i) => {
    if (m.end - m.start >= maxLen * 0.85) return;
    const limit = Math.min(duration, kept[i + 1] ? kept[i + 1].start : duration, m.start + maxLen);
    if (limit <= m.end) return;
    m.end = Math.round(Math.min(limit, Math.max(snapEnd(m.start + maxLen, sil, duration), m.end)) * 10) / 10;
  });
  return kept;
}

// The chapters of the whole video, so the user can pick the section they want
function cleanSections(raw, duration) {
  let r;
  try { r = JSON.parse(raw); } catch { const m = String(raw).match(/\{[\s\S]*\}/); try { r = m && JSON.parse(m[0]); } catch { r = null; } }
  const list = r && !Array.isArray(r) && Array.isArray(r.sections) ? r.sections : [];
  const out = [];
  for (const x of list.slice().sort((a, b) => Number(a.start) - Number(b.start))) {
    let start = Number(x.start), end = Number(x.end);
    if (!(start >= 0) || !(end > start) || start >= duration) continue;
    end = Math.min(end, duration);
    if (out.length && start < out[out.length - 1].end) start = out[out.length - 1].end;
    if (end - start < 10) continue;
    out.push({ start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10, title: String(x.title || "").slice(0, 70), summary: String(x.summary || "").slice(0, 200) });
  }
  return out.slice(0, 14);
}

function cleanReel(raw, duration, maxLen, sil = []) {
  let r;
  if (raw && typeof raw === "object") r = raw;
  else { try { r = JSON.parse(raw); } catch { const m = String(raw).match(/\{[\s\S]*\}/); try { r = m && JSON.parse(m[0]); } catch { r = null; } } }
  if (Array.isArray(r)) r = r[0];
  if (!r || !Array.isArray(r.parts)) throw new Error("The AI answer could not be read. Try again.");
  const parts = [];
  for (const p of r.parts.slice().sort((a, b) => Number(a.start) - Number(b.start))) {
    let start = Number(p.start), end = Number(p.end);
    if (!(start >= 0) || !(end > start) || start >= duration) continue;
    start = snapStart(start, sil); end = snapEnd(Math.min(end, duration), sil, duration);
    if (end - start < 3) continue;
    if (parts.length && start < parts[parts.length - 1].end) start = parts[parts.length - 1].end;
    if (end - start < 3) continue;
    parts.push({ start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10, lines: p.lines });
  }
  // Parts that touch (or nearly touch) are really one stretch of the video: keep only the first of them, so the reel is made of different places
  const spread = parts.filter((p, i) => i === 0 || p.start - parts[i - 1].end >= 8);
  const useParts = spread.length >= 3 || spread.length >= parts.length ? spread : parts;
  let total = 0; const kept = [];
  for (const p of useParts.slice(0, 8)) {
    const room = maxLen - total;
    if (room < 3) break;
    const len = Math.min(p.end - p.start, room);
    kept.push({ start: p.start, end: p.start + len, os: p.start, oe: p.start + len, lines: cleanLines(p.lines, p.start, p.start + len) });
    total += len;
  }
  if (!kept.length || total < 8) throw new Error("No clear highlights were found in this video.");
  // The chosen total is the target: a short reel grows toward it by letting every part run on a little, shared out evenly
  // (so it stays several different sections and never turns into one long stretch), and never into the next part
  if (total < maxLen * 0.9) {
    for (let round = 0; round < 3 && total < maxLen * 0.9; round++) {
      const share = (maxLen - total) / kept.length;
      kept.forEach((p, i) => {
        const limit = Math.min(duration, kept[i + 1] ? kept[i + 1].start - 2 : duration);
        const add = Math.min(share, Math.max(0, limit - p.end), 12);
        if (add < 0.5) return;
        p.end = Math.round((p.end + add) * 10) / 10; total += add;
      });
    }
  }
  return {
    title: String(r.title || "").slice(0, 90), summary: String(r.summary || "").slice(0, 300),
    tags: (Array.isArray(r.tags) ? r.tags : []).map(t => String(t).replace(/[^\p{L}\p{N}_]/gu, "")).filter(Boolean).slice(0, 8),
    parts: kept, seconds: total
  };
}

// Several different reels from one search (W.F 97): the AI gives {"reels":[...]}; an old-style single reel still works
function cleanReels(raw, duration, maxLen, sil = []) {
  let r;
  try { r = JSON.parse(raw); } catch { const m = String(raw).match(/\{[\s\S]*\}/); try { r = m && JSON.parse(m[0]); } catch { r = null; } }
  const list = r && !Array.isArray(r) && Array.isArray(r.reels) ? r.reels : (Array.isArray(r) ? r : (r ? [r] : []));
  const out = [];
  for (const x of list.slice(0, 3)) { try { out.push(cleanReel(x, duration, maxLen, sil)); } catch {} }
  if (!out.length) throw new Error("No clear highlights were found in this video.");
  return out;
}

const SECTIONS_ASK = " Also list 6 to 12 sections that cover the whole recording from start to end, in order, like chapters. Each section: {\"start\":number,\"end\":number,\"title\":short title,\"summary\":one short sentence saying what is talked about in it}. Each section must be at least 30 seconds long. Write them in the language spoken in the recording.";
const REEL_SECTIONS_ASK = " Inside the same JSON object also include \"sections\": a list of 6 to 12 chapters that cover the whole recording from start to end, in order. Each chapter: {\"start\":number,\"end\":number,\"title\":short title,\"summary\":one short sentence saying what is talked about in it}, at least 30 seconds long, written in the language spoken in the recording.";
async function askGemini(audioB64, duration, count, maxLen, reel, promptOverride, avoidNote = "", withSections = false) {
  const partMax = Math.max(25, Math.ceil(maxLen / 3)), lo = Math.max(20, Math.round(maxLen * 0.8));
  const prompt = promptOverride ? promptOverride : reel ?
    "You are an editor making THREE different short highlights videos from this recording (" + mmss(duration) + " long). " +
    "For each one, pick " + (maxLen <= 60 ? "3 to 6" : "4 to 8") + " of the most interesting short moments from different places in the recording, in the order they happen. Spread them across the whole recording (for example one from the early part, some from the middle, one from the end), with at least 30 seconds of the recording between one moment and the next, and never two moments right next to each other. " +
    "The three videos must use different moments from each other (no moment may appear in more than one video) and each should have its own theme or angle. If the recording is too short for three, give as many as you can. " +
    "Each moment must start at the beginning of a sentence and end at the end of one, and be between 5 and " + partMax + " seconds. " +
    "The moments of each video together must add up to between " + Math.round(maxLen * 0.9) + " and " + maxLen + " seconds, never more than " + maxLen + ". Moments inside a video must not overlap. Give start and end in seconds from the beginning. " +
    "Reply with only a JSON object: {\"reels\":[{\"title\":short catchy title,\"summary\":one or two sentences for a caption,\"tags\":[3 to 6 hashtag words without #],\"parts\":[{\"start\":number,\"end\":number,\"lines\":[{\"start\":number,\"end\":number,\"text\":\"the words spoken, 3 to 7 words\"}]}]}, ...]}. Each part's lines must cover everything spoken in that part, in order, with times in seconds from the beginning of the recording. " +
    "Write the titles, summaries and tags in the language spoken in the recording." + (withSections ? REEL_SECTIONS_ASK : "") + avoidNote :
    "You are an editor making short social media clips from this recording (" + mmss(duration) + " long). " +
    "Listen to it and pick the " + count + " most interesting, shareable moments: strong opinions, stories, surprising facts, useful tips, emotional or funny moments. " +
    "Each clip must start at the beginning of a thought and end at the end of one, be between " + lo + " and " + maxLen + " seconds long (aim for about " + maxLen + " seconds whenever the thought lasts that long), and must not overlap another. " +
    "Give start and end in seconds from the beginning of the recording. " +
    "Reply with only a JSON object {\"moments\":[...]" + (withSections ? ",\"sections\":[...]" : "") + "}. Each item of moments: {\"start\":number,\"end\":number,\"title\":short catchy title,\"summary\":one or two sentences for a caption,\"tags\":[3 to 6 hashtag words without #],\"score\":1-10 how likely it is to do well,\"lines\":[{\"start\":number,\"end\":number,\"text\":\"the words spoken, 3 to 7 words\"}]}. The lines must cover everything spoken in that clip, in order, with times in seconds from the beginning of the recording. " +
    "Write the title, summary and tags in the language spoken in the recording." + (withSections ? SECTIONS_ASK : "") + avoidNote;
  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [{ inline_data: { mime_type: "audio/mp3", data: audioB64 } }, { text: prompt }] }],
    generationConfig: { temperature: 0.4, responseMimeType: "application/json", maxOutputTokens: 65536 }
  });
  // If one model is busy, wait briefly, retry, then fall back to the next model
  const models = [GEMINI_MODEL, ...GEMINI_FALLBACKS.filter(m => m !== GEMINI_MODEL)];
  let last = 0;
  const deadline = Date.now() + 240000; // stay inside the time Supabase allows
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline) break;
      let r;
      try {
        r = await fetch(GEMINI_BASE + "/v1beta/models/" + model + ":generateContent", {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY }, body: payload,
          signal: AbortSignal.timeout(150000)
        });
      } catch { last = 0; continue; }
      if (r.ok) {
        const data = await r.json();
        const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
        if (text) return text;
        last = 204; break;
      }
      last = r.status;
      if (![429, 500, 503, 504].includes(r.status)) break; // not a busy error: try the next model
      await new Promise(ok => setTimeout(ok, 1500));
    }
  }
  throw new Error("The AI service is busy (" + last + "). Please try again in a minute.");
}

// Subtitles for seconds the user added by making a clip longer (the first search only wrote lines for the original part)
async function transcribeGap(src, a, b, dir) {
  const f = path.join(dir, "gap-" + Math.round(a * 10) + ".mp3");
  await ffmpeg(["-y", "-ss", String(a), "-t", String(b - a), "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", f], b - a, () => {});
  const prompt = "Transcribe the speech in this audio as subtitle lines of 3 to 7 words each, in the language spoken. " +
    "Reply with only a JSON array: [{\"start\":number,\"end\":number,\"text\":\"the words spoken\"}], with times in seconds from the beginning of THIS audio. If nobody speaks, reply [].";
  const raw = await askGemini(fs.readFileSync(f).toString("base64"), b - a, 1, 60, false, prompt);
  let list; try { list = JSON.parse(raw); } catch { const m = String(raw).match(/\[[\s\S]*\]/); try { list = m && JSON.parse(m[0]); } catch { list = []; } }
  if (!Array.isArray(list)) return [];
  return list.map(l => ({ start: Number(l.start) + a, end: Number(l.end) + a, text: l.text }));
}

// Finds the ranges a part was extended by, compared with what the AI first wrote subtitles for
function extensions(part, orig) {
  const out = [];
  if (!orig || !(orig.start >= 0) || !(orig.end > orig.start)) return out;
  if (orig.start - part.start >= 1) out.push([part.start, Math.min(orig.start, part.end)]);
  if (part.end - orig.end >= 1) out.push([Math.max(orig.end, part.start), part.end]);
  return out.filter(([a, b]) => b - a >= 1);
}

class HttpError extends Error { constructor(msg, status) { super(msg); this.status = status || 400; } }

// Finds the best moments. report(percent, stage) is called as it goes.
async function runAnalyze(body, report) {
  const count = Math.max(1, Math.min(6, parseInt(body.count, 10) || 3));
  const maxLen = Math.max(20, Math.min(MAX_CLIP_SECONDS, parseInt(body.maxSeconds, 10) || 60));
  const maxMinutes = Math.max(1, Math.min(60, parseInt(body.maxMinutes, 10) || 60));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "an-"));
  try {
    const audio = path.join(dir, "audio.mp3");
    report(1, "Getting your video");
    const src = await getSource(String(body.url || ""), f => report(1 + f * 34, "Getting your video"));
    const duration = await probeSeconds(src);
    if (duration > MAX_SOURCE_SECONDS) throw new HttpError("Videos can be at most 60 minutes.", 400);
    if (Math.ceil(duration / 60) > maxMinutes) throw new HttpError("This video is " + Math.ceil(duration / 60) + " minutes long, which is more than your credits cover.", 400);
    report(35, "Preparing the audio");
    await ffmpeg(["-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", audio], duration, f => report(35 + f * 10, "Preparing the audio"));
    const b64 = fs.readFileSync(audio).toString("base64");
    const reel = body.mode === "reel";
    // The AI gives no progress of its own, so this part eases from 45% toward 92% as time passes
    const t0 = Date.now();
    const timer = setInterval(() => report(45 + 47 * (1 - Math.exp(-(Date.now() - t0) / 70000)), "Listening and picking the best moments"), 1000);
    let answer, sil;
    const avoid = (Array.isArray(body.avoid) ? body.avoid : []).slice(0, 30).map(r => [Number(r && r[0]), Number(r && r[1])]).filter(r => r[0] >= 0 && r[1] > r[0]);
    const avoidNote = avoid.length ? " Do NOT choose anything that overlaps these parts, which were already used (in seconds): " + avoid.map(r => Math.round(r[0]) + " to " + Math.round(r[1])).join(", ") + "." : "";
    const withSections = !avoid.length; // a "find more" search keeps the sections the user already has
    const ask = () => askGemini(b64, duration, count, maxLen, reel, undefined, avoidNote, withSections);
    let picked = [], failed;
    try {
      [answer, sil] = await Promise.all([ask(), detectSilences(audio)]);
      // The AI sometimes sends a cut-off or unusable answer for a video that worked before, so ask once more before giving up
      for (let go = 0; go < 2; go++) {
        if (go) answer = await ask();
        try {
          picked = (reel ? cleanReels(answer, duration, maxLen, sil) : cleanMoments(answer, duration, count, maxLen, sil));
          failed = null;
        } catch (err) { failed = err; picked = []; }
        if (picked.length) break;
      }
    }
    finally { clearInterval(timer); }
    if (failed) throw new HttpError(failed.message, 422);
    report(94, "Finishing");
    const base = { duration: Math.ceil(duration), minutes: Math.ceil(duration / 60), sections: withSections ? cleanSections(answer, duration) : [] };
    if (reel) {
      const reels = picked
        .filter(rl => !avoid.some(r => rl.parts.some(p => Math.min(p.end, r[1]) - Math.max(p.start, r[0]) > 3)));
      if (!reels.length) throw new HttpError(avoid.length ? "No new moments were found. This video may be fully covered already." : "No clear highlights were found in this video.", 422);
      return { ...base, reel: reels[0], reels };
    }
    const moments = picked
      .filter(m => !avoid.some(r => Math.min(m.end, r[1]) - Math.max(m.start, r[0]) > 3)); // never repeat a clip the user already has
    if (!moments.length) throw new HttpError(avoid.length ? "No new moments were found. This video may be fully covered already." : "No clear moments were found in this video.", 422);
    return { ...base, moments };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function analyze(req, res) {
  const body = await readBody(req);
  if (!GEMINI_KEY) return json(res, 500, { error: "The AI key is not set on the server." });
  if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." });
  running++;
  try { json(res, 200, await runAnalyze(body, () => {})); }
  catch (e) { json(res, e.status || 400, { error: e.message }); }
  finally { running--; }
}

function readBody(req) {
  if (req._body) return Promise.resolve(req._body);
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", c => { data += c; if (data.length > 300000) { reject(new Error("Request too large.")); req.destroy(); } });
    req.on("end", () => { try { req._body = JSON.parse(data || "{}"); resolve(req._body); } catch { reject(new Error("Bad request.")); } });
  });
}

// Builds an ASS subtitle file for one piece. Times are relative to the start of the piece.
function assTime(t) {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = (t % 60).toFixed(2).padStart(5, "0");
  return h + ":" + String(m).padStart(2, "0") + ":" + sec;
}
// The size the video is really shown at (after any rotation and non-square pixels), read from one decoded frame
async function shownSize(src, at, dir) {
  const shot = path.join(dir, "shape.png");
  const read = async seek => {
    fs.rmSync(shot, { force: true });
    await ffmpeg(["-y", ...seek, "-i", src, "-frames:v", "1", "-vf", "scale=trunc(iw*sar/2)*2:ih", shot]);
    const b = fs.readFileSync(shot);
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  try { return await read(["-ss", String(at)]); } catch { return read([]); }
}
// Keeps the video's own shape: the short side becomes 720 and the long side is never more than 1280
function outputSize(w, h) {
  const k = Math.min(720 / Math.min(w, h), 1280 / Math.max(w, h));
  return [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2];
}
function writeAss(file, lines, offset, w, h) {
  const tall = h > w;
  const size = Math.round(tall ? 56 * w / 720 : 42 * Math.min(w, h) / 720), marginV = Math.round(tall ? 260 * h / 1280 : 50 * h / 720);
  let out = "[Script Info]\nScriptType: v4.00+\nPlayResX: " + w + "\nPlayResY: " + h + "\nWrapStyle: 0\n\n" +
    "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n" +
    "Style: Default,DejaVu Sans,"+ size +",&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,4,1,2,40,40," + marginV + ",1\n\n" +
    "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
  for (const l of lines) {
    const text = String(l.text).replace(/[{}\\]/g, "").trim();
    if (text) out += "Dialogue: 0," + assTime(l.start - offset) + "," + assTime(l.end - offset) + ",Default,,0,0,0,," + text + "\n";
  }
  fs.writeFileSync(file, out);
}

// Cuts one piece, or several pieces joined into one video. All pieces use identical settings so joining is lossless.
// W.F 114: an optional style {look, strength, motion, transition} adds a colour look, a camera effect, fades and transitions.
// With no style the clip is cut exactly as before.
function cleanStyle(raw) {
  if (!raw || typeof raw !== "object") return null;
  const fxm = require("./fx");
  const look = fxm.canonLook(String(raw.look || "")) && !fxm.broken.has("look:" + fxm.canonLook(String(raw.look))) ? fxm.canonLook(String(raw.look)) : "";
  const pair = fxm.motionPair(String(raw.motion || ""), String(raw.effect || ""));
  const mv = fxm.MOTION_BY[pair.motion];
  let motion = mv && mv.video && pair.motion !== "none" && String(raw.motion || "") && pair.motion !== "auto" ? pair.motion : "";
  if (!raw.motion || fxm.MOTION_TO_EFFECT[String(raw.motion)]) motion = "";
  const effect = pair.effect !== "none" ? pair.effect : "";
  const tr = fxm.canonTrans(String(raw.transition || ""));
  const transition = tr && tr !== "cut" && !fxm.broken.has("transition:" + tr) ? tr : "";
  const strength = ["light", "normal", "strong"].includes(raw.strength) ? raw.strength : "normal";
  const opening = fxm.OPEN_BY[raw.opening] && raw.opening !== "none" && !fxm.broken.has("opening:" + raw.opening) ? raw.opening : "";
  const ending = fxm.END_BY[raw.ending] && raw.ending !== "none" && !fxm.broken.has("ending:" + raw.ending) ? raw.ending : "";
  const vfx = ["freeze", "reverse", "slowmo", "timelapse"].includes(raw.vfx) ? raw.vfx : "";
  return look || motion || effect || transition || opening || ending || vfx ? { look, motion, effect, transition, strength, opening, ending, vfx } : null;
}

// One short "moment" effect on a part of the video (freeze, reverse, slow motion, timelapse). Returns the filter text, the labels it ends in and the new length.
function vfxGraph(kind, len, vIn, hasA, tag) {
  const mid = len / 2;
  const seg = (list) => {
    // list of [from, to, speed, reverse]; builds trim/setpts per piece, then joins them
    let g = "[" + vIn + "]split=" + list.length + list.map((_, k) => "[" + tag + "v" + k + "]").join("") + ";";
    if (hasA) g += "[0:a]asplit=" + list.length + list.map((_, k) => "[" + tag + "a" + k + "]").join("") + ";";
    let cat = "", total = 0;
    list.forEach(([f, t, sp, rev], k) => {
      g += "[" + tag + "v" + k + "]trim=" + f.toFixed(2) + ":" + t.toFixed(2) + ",setpts=PTS-STARTPTS" + (rev ? ",reverse,setpts=PTS-STARTPTS" : "") + (sp !== 1 ? ",setpts=PTS/" + sp : "") + "[" + tag + "w" + k + "];";
      if (hasA) g += "[" + tag + "a" + k + "]atrim=" + f.toFixed(2) + ":" + t.toFixed(2) + ",asetpts=PTS-STARTPTS" + (rev ? ",areverse" : "") + (sp !== 1 ? ",atempo=" + sp : "") + "[" + tag + "x" + k + "];";
      cat += "[" + tag + "w" + k + "]" + (hasA ? "[" + tag + "x" + k + "]" : "");
      total += (t - f) / sp;
    });
    g += cat + "concat=n=" + list.length + ":v=1:a=" + (hasA ? 1 : 0) + "[" + tag + "V]" + (hasA ? "[" + tag + "A]" : "");
    return { g, v: tag + "V", a: hasA ? tag + "A" : "", len: total };
  };
  if (kind === "freeze") {
    // The picture holds on the last frame for 1.5 seconds while the sound keeps going
    return { g: "[" + vIn + "]trim=duration=" + len.toFixed(2) + ",setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1.5[" + tag + "V]" + (hasA ? ";[0:a]atrim=0:" + (len + 1.5).toFixed(2) + ",asetpts=PTS-STARTPTS[" + tag + "A]" : ""), v: tag + "V", a: hasA ? tag + "A" : "", len: len + 1.5 };
  }
  if (len < 5) return null;
  const w = Math.min(3, len * 0.3), w2 = w / 2;
  if (kind === "reverse") return seg([[0, len, 1, false], [len - 2, len, 1, true]]);
  if (kind === "slowmo") return seg([[0, mid - w2, 1, false], [mid - w2, mid + w2, 0.5, false], [mid + w2, len, 1, false]]);
  if (kind === "timelapse") return seg([[0, mid - w, 1, false], [mid - w, mid + w, 2, false], [mid + w, len, 1, false]]);
  return null;
}

async function cutParts(src, out, parts, vertical, captions, onFrac, style) {
  const enc = ["-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "44100", "-ac", "2", "-movflags", "+faststart"];
  const dir = path.dirname(out);
  const st = cleanStyle(style);
  const [W, H] = vertical ? [720, 1280] : outputSize(...await shownSize(src, parts[0].start, dir));
  const joined = parts.length > 1;
  const srcAudio = st && (st.vfx || st.opening || st.ending || st.effect || st.transition) ? await hasAudio(src) : true;
  const lensOut = parts.map(p => p.end - p.start); // the real length of each part after any moment effect
  // returns the ffmpeg arguments for one part (and its final length in lensOut)
  const filterFor = (p, i) => {
    const base = "scale=trunc(iw*sar/2)*2:ih," + (vertical ? "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'," : "") + "scale=" + W + ":" + H + ",setsar=1";
    const ass = captions && p.lines && p.lines.length ? path.join(dir, "cap" + i + ".ass") : "";
    if (ass) writeAss(ass, p.lines, p.start, W, H);
    const len = p.end - p.start;
    const first = i === 0, lastP = i === parts.length - 1;
    const fadeEnds = st && !joined && len > 2 && (st.transition || st.opening || st.ending);
    const needGraph = st && (st.look || st.motion || st.effect || st.vfx || st.opening || st.ending || fadeEnds);
    if (!needGraph) return ["-vf", base + (ass ? ",ass=" + ass : ""), "-t", String(len.toFixed(2))];
    const fxm = require("./fx");
    let g = "[0:v]" + base + "[b]", cur = "b";
    if (st.motion) { g += ";" + fxm.videoMotion(st.motion, len, W, H, cur, "mo", "mo" + i, st.strength); cur = "mo"; }
    if (st.look) { g += ";" + fxm.lookGraph(st.look, st.strength, cur, "lk", "lk" + i); cur = "lk"; }
    g += ";[" + cur + "]" + (ass ? "ass=" + ass : "null") + "[tx]"; cur = "tx";
    let aLabel = "", outLen = len;
    if (st.vfx) {
      const x = vfxGraph(st.vfx, len, cur, srcAudio, "vf" + i);
      if (x) { g += ";" + x.g; cur = x.v; aLabel = x.a; outLen = x.len; }
    }
    lensOut[i] = outLen;
    // Opening and extra effect play on a held first frame BEFORE the video, ending and extra effect on a held last frame AFTER it,
    // so they are easy to see and never cover the video. First part gets the intro, last part gets the outro (a single part gets both).
    const useOpen = first && (st.opening || st.effect || (!joined && st.transition)), useEnd = lastP && (st.ending || st.effect || (!joined && st.transition));
    const HOLD = 1.2;
    let lead = 0, tail = 0, A = aLabel ? "[" + aLabel + "]" : (srcAudio ? "[0:a]" : "");
    if (useOpen) {
      g += ";[" + cur + "]split=2[mv][ih];[ih]trim=end_frame=1,setpts=PTS-STARTPTS,loop=loop=-1:size=1:start=0,trim=duration=" + HOLD + ",setpts=PTS-STARTPTS,fps=30[ih2]";
      let ic = "ih2";
      if (st.effect) { g += ";" + fxm.lightFx(st.effect, HOLD, W, H, ic, "ie", "ie" + i, st.strength); ic = "ie"; }
      g += ";" + fxm.introGraph(st.opening || (st.effect ? "fadeblack" : "fadeblack"), ic, "io", W, HOLD);
      g += ";[io][mv]concat=n=2:v=1:a=0[cv1]"; cur = "cv1"; lead = HOLD;
    }
    if (useEnd) {
      const outAt = (outLen + lead).toFixed(2);
      g += ";[" + cur + "]tpad=stop_mode=clone:stop_duration=" + HOLD + ",setpts=PTS-STARTPTS,split=2[x1][x2];[x1]trim=end=" + outAt + ",setpts=PTS-STARTPTS[mv2];[x2]trim=start=" + outAt + ",setpts=PTS-STARTPTS,trim=duration=" + HOLD + ",setpts=PTS-STARTPTS,fps=30[oh2]";
      let oc = "oh2";
      if (st.effect) { g += ";" + fxm.lightFx(st.effect, HOLD, W, H, oc, "oe", "oe" + i, st.strength); oc = "oe"; }
      g += ";" + fxm.outroGraph(st.ending || "fadeblack", oc, "oo", W, HOLD);
      g += ";[mv2][oo]concat=n=2:v=1:a=0[cv2]"; cur = "cv2"; tail = HOLD;
    }
    const total = outLen + lead + tail;
    lensOut[i] = total;
    if (!lead && !tail && !aLabel) return ["-filter_complex", g, "-map", "[" + cur + "]", "-map", "0:a?", "-t", String(total.toFixed(2))];
    if (A) {
      const af = [];
      if (lead) af.push("adelay=" + Math.round(lead * 1000) + ":all=1");
      if (tail) af.push("apad=pad_dur=" + tail);
      g += ";" + A + (af.length ? af.join(",") : "anull") + "[ao]";
      return ["-filter_complex", g, "-map", "[" + cur + "]", "-map", "[ao]", "-t", String(total.toFixed(2))];
    }
    return ["-filter_complex", g, "-map", "[" + cur + "]", "-t", String(total.toFixed(2))];
  };
  if (parts.length === 1) {
    await ffmpeg(["-y", "-ss", String(parts[0].start), "-i", src, ...filterFor(parts[0], 0), ...enc, out], parts[0].end - parts[0].start, onFrac);
    return;
  }
  const list = [], totalLen = parts.reduce((t, p) => t + (p.end - p.start), 0), files = [];
  let doneLen = 0;
  for (let i = 0; i < parts.length; i++) {
    const f = path.join(dir, "part" + i + ".mp4"), len = parts[i].end - parts[i].start;
    await ffmpeg(["-y", "-ss", String(parts[i].start), "-i", src, ...filterFor(parts[i], i), ...enc, f], len, fr => { if (onFrac) onFrac((doneLen + fr * len) / totalLen * 0.97); });
    doneLen += len;
    list.push("file '" + f + "'");
    files.push(f);
  }
  if (st && st.transition) {
    // Join with a real transition (and a matching sound crossfade) instead of a hard cut
    const fxm = require("./fx"), lens = lensOut.slice();
    const plan = fxm.joinPlan(parts.map(() => st.transition), lens, 2.2);
    const sound = await hasAudio(files[0]);
    const args = ["-y"];
    files.forEach(f => args.push("-i", f));
    const jg = fxm.joinGraph(files.map((_, i) => i + ":v"), lens, plan, "jv", W, H, "jn");
    let g = jg.g.join(";"), aPrev = "0:a";
    if (sound) {
      for (let i = 1; i < files.length; i++) g += ";[" + aPrev + "][" + i + ":a]acrossfade=d=" + Math.max(0.1, plan[i - 1].d).toFixed(3) + "[a" + i + "]", aPrev = "a" + i;
    }
    args.push("-filter_complex", g, "-map", "[jv]", ...(sound ? ["-map", "[" + aPrev + "]"] : []), ...enc, out);
    await ffmpeg(args, jg.total);
    return;
  }
  fs.writeFileSync(path.join(dir, "list.txt"), list.join("\n"));
  await ffmpeg(["-y", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-c", "copy", "-movflags", "+faststart", out]);
}

// Logo and music (W.F 90): one extra pass over the finished clip. Files come from the user's private storage.
const BRAND_HOST = /\.r2\.cloudflarestorage\.com$/i;
const LOGO_PCT = { small: 0.12, medium: 0.18, large: 0.26 };
const MUSIC_VOL = { low: 0.12, medium: 0.25, high: 0.5 };
const LOGO_POS = { tl: "24:24", tr: "main_w-overlay_w-24:24", bl: "24:main_h-overlay_h-24", br: "main_w-overlay_w-24:main_h-overlay_h-24" };

async function fetchBrand(rawUrl, dest, maxBytes) {
  const u = new URL(rawUrl);
  if (u.protocol !== "https:" || !BRAND_HOST.test(u.hostname)) throw new HttpError("That logo or music file is not allowed.", 400);
  await download(rawUrl, dest, 0);
  if (fs.statSync(dest).size > maxBytes) throw new HttpError("The logo or music file is too large.", 400);
}

function hasAudio(file) {
  return new Promise(resolve => {
    const p = spawn("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file], { stdio: ["ignore", "pipe", "ignore"] });
    let out = ""; p.stdout.on("data", d => { out += d; });
    p.on("close", () => resolve(out.trim().length > 0)); p.on("error", () => resolve(true));
  });
}

// W.F 109 and 110: photo clips and the AI storyboard (see photos.js and fx.js)
const fx = require("./fx");
async function geminiParts(parts) {
  const payload = JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.6, responseMimeType: "application/json", maxOutputTokens: 4096 } });
  const models = [GEMINI_MODEL, ...GEMINI_FALLBACKS.filter(m => m !== GEMINI_MODEL)];
  let last = 0;
  const deadline = Date.now() + 120000;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline) break;
      let r;
      try { r = await fetch(GEMINI_BASE + "/v1beta/models/" + model + ":generateContent", { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY }, body: payload, signal: AbortSignal.timeout(90000) }); }
      catch { last = 0; continue; }
      if (r.ok) {
        const data = await r.json();
        const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
        if (text) return text;
        last = 204; break;
      }
      last = r.status;
      if (![429, 500, 503, 504].includes(r.status)) break;
      await new Promise(ok => setTimeout(ok, 1500));
    }
  }
  throw new HttpError("The AI service is busy (" + last + "). Please try again in a minute.", 502);
}
const photos = require("./photos")({ ffmpeg, download, HttpError, BRAND_HOST, LOGO_PCT, LOGO_POS, MUSIC_VOL, gemini: p => impl.gemini(p) });
impl.gemini = geminiParts;
impl.fetchBrand = fetchBrand;
impl.download = download;
async function brandPass(file, body, vertical, seconds, dir, onFrac) {
  const wantLogo = typeof body.logoUrl === "string" && body.logoUrl, wantMusic = typeof body.musicUrl === "string" && body.musicUrl;
  if (!wantLogo && !wantMusic) return;
  const logo = path.join(dir, "logo.bin"), music = path.join(dir, "music.bin"), out2 = path.join(dir, "branded.mp4");
  if (wantLogo) await impl.fetchBrand(body.logoUrl, logo, 3 * 1024 * 1024);
  if (wantMusic) await impl.fetchBrand(body.musicUrl, music, 25 * 1024 * 1024);
  const W = (await shownSize(file, 0, dir))[0];
  const args = ["-y", "-i", file];
  let li = -1, mi = -1, n = 1;
  if (wantLogo) { args.push("-i", logo); li = n++; }
  if (wantMusic) {
    // Long music: use its strongest stretch (or the start, if the user asked for that) instead of looping from the beginning
    let from = 0, loop = true;
    try {
      const info = await photos.probe(music);
      if (info.duration > seconds + 3) { loop = false; if (!(body.musicStart === "start" || (body.style && body.style.musicStart === "start"))) from = await photos.bestMusicStart(music, info.duration, seconds, dir); }
    } catch { /* keep looping from the start */ }
    if (loop) args.push("-stream_loop", "-1", "-i", music); else args.push("-ss", from.toFixed(2), "-i", music);
    mi = n++;
  }
  const parts = [];
  let vmap = "0:v", amap = "0:a?";
  if (wantLogo) {
    const w = Math.round(W * (LOGO_PCT[body.logoSize] || LOGO_PCT.medium));
    parts.push("[" + li + ":v]scale=" + w + ":-1[lg]", "[0:v][lg]overlay=" + (LOGO_POS[body.logoPos] || LOGO_POS.br) + "[v]");
    vmap = "[v]";
  }
  if (wantMusic) {
    const vol = MUSIC_VOL[body.musicVol] || MUSIC_VOL.low;
    if (await hasAudio(file)) parts.push("[0:a]volume=1[a0]", "[" + mi + ":a]volume=" + vol + ",afade=t=in:d=0.6[a1]", "[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]");
    else parts.push("[" + mi + ":a]volume=" + Math.min(1, vol * 3) + "[a]");
    amap = "[a]";
  }
  args.push("-filter_complex", parts.join(";"), "-map", vmap, "-map", amap);
  args.push(...(wantLogo ? ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"] : ["-c:v", "copy"]));
  args.push("-c:a", "aac", "-ar", "44100", "-ac", "2", "-shortest", "-movflags", "+faststart", out2);
  await ffmpeg(args, seconds, onFrac);
  fs.renameSync(out2, file);
}

function readParts(body) {
  let parts = Array.isArray(body.parts) && body.parts.length
    ? body.parts.slice(0, 8).map(p => ({ start: Number(p.start), end: Number(p.end), lines: p.lines }))
    : [{ start: Number(body.start), end: Number(body.end), lines: body.lines }];
  if (parts.some(p => !(p.start >= 0) || !(p.end > p.start))) return null;
  if (parts.reduce((t, p) => t + (p.end - p.start), 0) > MAX_CLIP_SECONDS + 1) return null;
  for (const p of parts) p.lines = cleanLines(p.lines, p.start, p.end);
  return parts;
}

// Makes the clip file. The caller deletes `dir` when finished.
async function runCut(body, report) {
  const parts = readParts(body);
  if (!parts) throw new HttpError("Give valid start and end times. A clip can be at most 3 minutes in total.", 400);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-"));
  try {
    const out = path.join(dir, "clip.mp4");
    report(1, "Getting your video");
    const src = await getSource(String(body.url || ""), f => report(1 + f * 29, "Getting your video"));
    if (body.captions === true && GEMINI_KEY && Array.isArray(body.orig)) {
      report(30, "Writing subtitles for the new seconds");
      let gaps = 0;
      for (let i = 0; i < parts.length; i++) {
        for (const [a, b] of extensions(parts[i], body.orig[i])) {
          if (gaps++ >= 4) break;
          try { parts[i].lines = cleanLines((parts[i].lines || []).concat(await transcribeGap(src, a, b, dir)), parts[i].start, parts[i].end).sort((x, y) => x.start - y.start); }
          catch (e) { console.error("gap subtitles failed:", e.message); } // the clip is still made, just without them
        }
      }
    }
    report(31, "Cutting your clip");
    const branded = Boolean(body.logoUrl || body.musicUrl);
    await cutParts(src, out, parts, body.vertical === true, body.captions === true, f => report(31 + f * (branded ? 50 : 67), body.captions === true ? "Cutting and adding subtitles" : "Cutting your clip"), body.style);
    if (branded) {
      report(82, "Adding your logo and music");
      const seconds = parts.reduce((t, p) => t + (p.end - p.start), 0);
      await brandPass(out, body, body.vertical === true, seconds, dir, f => report(82 + f * 16, "Adding your logo and music"));
    }
    return { dir, out };
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
}

async function cut(req, res) {
  const body = await readBody(req);
  if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." });
  running++;
  try {
    const { dir, out } = await runCut(body, () => {});
    const stat = fs.statSync(out);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size });
    fs.createReadStream(out).pipe(res).on("close", () => fs.rmSync(dir, { recursive: true, force: true }));
  } catch (e) { json(res, e.status || 400, { error: e.message }); }
  finally { running--; }
}

// ---- Background jobs with live progress. The app asks "how far along is job X?" every second or two ----
const jobs = new Map();
const JOB_KEEP_MS = 20 * 60 * 1000;
const ANALYSIS_KEEP_MS = 60 * 60 * 1000; // a paid search stays usable for an hour
const MAX_CUTS = 6; // cuts allowed per paid search

function startJob(type, owner, body) {
  const job = { id: crypto.randomUUID(), type, owner: String(owner || ""), status: "running", percent: 0, stage: "Starting", result: null, error: "", charged: false, cost: 0, file: null, dir: null, cuts: 0, more: type === "analyze" && body.more === true, url: type === "analyze" ? String(body.url || "") : "", parent: null, createdAt: Date.now() };
  jobs.set(job.id, job);
  const report = (p, stage) => { job.percent = Math.max(job.percent, Math.min(99, Math.round(p))); if (stage) job.stage = stage; };
  running++;
  (async () => {
    try {
      if (type === "analyze") job.result = await runAnalyze(body, report);
      else if (type === "story") job.result = await photos.runStory(body, report);
      else if (type === "photos") { const r = await photos.runPhotos(body, report); job.file = r.out; job.dir = r.dir; }
      else { const r = await runCut(body, report); job.file = r.out; job.dir = r.dir; }
      job.percent = 100; job.stage = "Done"; job.status = "done";
    } catch (e) {
      job.status = "error"; job.error = e.message || "Something went wrong.";
      if (job.parent) job.parent.cuts = Math.max(0, job.parent.cuts - 1); // a failed cut does not count
    }
    finally { running--; }
  })();
  return job;
}

function cleanJobs() {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (now - j.createdAt > (j.type === "analyze" ? ANALYSIS_KEEP_MS : JOB_KEEP_MS)) { if (j.dir) fs.rmSync(j.dir, { recursive: true, force: true }); jobs.delete(id); }
  }
}
if (require.main === module) setInterval(cleanJobs, 60000).unref();

function jobView(j) {
  return { id: j.id, type: j.type, owner: j.owner, status: j.status, percent: j.percent, stage: j.stage, error: j.error, charged: j.charged, cost: j.cost, more: j.more, result: j.status === "done" ? j.result : null, hasFile: !!j.file };
}

async function jobRoutes(req, res) {
  if (req.method === "POST" && (req.url === "/story" || req.url === "/photos")) {
    const body = await readBody(req);
    const type = req.url === "/story" ? "story" : "photos";
    if (type === "story" && !GEMINI_KEY) return json(res, 500, { error: "The AI key is not set on the server." }), true;
    if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." }), true;
    const mine = [...jobs.values()].filter(j => j.owner === String(body.owner || "") && j.status === "running" && (j.type === "photos" || j.type === "story")).length;
    if (mine >= 2) return json(res, 429, { error: "You already have clips being made. Wait for them to finish." }), true;
    const job = startJob(type, body.owner, body);
    return json(res, 200, { jobId: job.id }), true;
  }
  if (req.method === "POST" && (req.url === "/analyze" || req.url === "/cut")) {
    const body = await readBody(req);
    if (body.async !== true) return null;
    const type = req.url === "/analyze" ? "analyze" : "cut";
    if (type === "analyze" && !GEMINI_KEY) return json(res, 500, { error: "The AI key is not set on the server." }), true;
    if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." }), true;
    let parent = null;
    if (type === "analyze" && body.more === true) {
      // "Find more clips" is only for a video the same person already paid to search
      const base = jobs.get(String(body.moreOf || ""));
      const same = (a, b) => { try { const x = new URL(a), y = new URL(b); return BRAND_HOST.test(x.hostname) && x.hostname === y.hostname ? x.origin + x.pathname === y.origin + y.pathname : x.href === y.href; } catch { return false; } };
      if (!base || base.type !== "analyze" || base.owner !== String(body.owner || "") || !base.charged || !same(base.url, String(body.url || ""))) {
        return json(res, 403, { error: "Search the video first. Then you can find more clips from it." }), true;
      }
    }
    if (type === "cut") {
      // A cut must belong to a paid search by the same person, and each search allows a few cuts
      parent = jobs.get(String(body.analysisId || ""));
      if (!parent || parent.type !== "analyze" || parent.owner !== String(body.owner || "")) return json(res, 403, { error: "Search for moments first. This search has expired, so please run it again." }), true;
      if (!parent.charged) return json(res, 403, { error: "This search is not finished yet." }), true;
      if (parent.cuts >= MAX_CUTS) return json(res, 403, { error: "You have used all " + MAX_CUTS + " cuts for this search. Search the video again to make more." }), true;
      parent.cuts++;
      body.url = parent.url; // always cut the video that was paid for
    }
    const job = startJob(type, body.owner, body);
    job.parent = parent;
    return json(res, 200, { jobId: job.id }), true;
  }
  const m = req.url.match(/^\/job\/([0-9a-f-]{36})(\/file|\/charged)?$/);
  if (!m) return null;
  const j = jobs.get(m[1]);
  if (!j) return json(res, 404, { error: "That job was not found. It may have expired." }), true;
  if (req.method === "GET" && !m[2]) return json(res, 200, jobView(j)), true;
  if (req.method === "POST" && m[2] === "/charged") {
    const body = await readBody(req);
    j.charged = true; j.cost = Number(body.cost) || 0;
    return json(res, 200, { ok: true }), true;
  }
  if (req.method === "GET" && m[2] === "/file") {
    if (j.type === "photos" && !j.charged) return json(res, 403, { error: "This clip has not been paid for yet." }), true;
    if (!j.file || !fs.existsSync(j.file)) return json(res, 404, { error: "The clip is not ready." }), true;
    const stat = fs.statSync(j.file);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size });
    fs.createReadStream(j.file).pipe(res);
    return true;
  }
  return null;
}

// W.F 91: save a logo or song from a link into the person's private storage (so it never breaks later)
const kindProbe = file => new Promise(resolve => {
  const p = spawn("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file], { stdio: ["ignore", "pipe", "ignore"] });
  let out = ""; p.stdout.on("data", d => { out += d; });
  p.on("close", () => resolve(out)); p.on("error", () => resolve(""));
});
async function brandFetchRoute(req, res) {
  const body = await readBody(req);
  const kind = body.kind === "music" ? "music" : "logo";
  const max = kind === "logo" ? 3 * 1024 * 1024 : 25 * 1024 * 1024;
  let put;
  try { put = new URL(String(body.putUrl || "")); } catch { return json(res, 400, { error: "Bad request." }); }
  if (put.protocol !== "https:" || !BRAND_HOST.test(put.hostname)) return json(res, 400, { error: "Bad request." });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brand-"));
  try {
    const f = path.join(dir, "in");
    try { await impl.download(String(body.url || ""), f, 0, undefined, max); }
    catch (e) { return json(res, 400, { error: /too large/i.test(e.message) ? "That file is too large. The logo can be 3 MB and music 25 MB." : "Could not open that link. Make sure it is public and a direct link to the file." }); }
    const kinds = await kindProbe(f);
    if (!(kind === "logo" ? /video/.test(kinds) : /audio/.test(kinds))) return json(res, 400, { error: kind === "logo" ? "That link is not a picture. Use a link to a png, jpg or webp image." : "That link is not a sound file. Use a link to an mp3, m4a, wav, aac or ogg file." });
    const r = await fetch(put, { method: "PUT", body: fs.readFileSync(f) });
    if (!r.ok) return json(res, 502, { error: "Could not save the file. Try again." });
    json(res, 200, { ok: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// W.F 116: a photo from a link. The server fetches it, shrinks it to a jpg and stores it in the user's private upload area.
async function photoFetchRoute(req, res) {
  const body = await readBody(req);
  let put;
  try { put = new URL(String(body.putUrl || "")); } catch { return json(res, 400, { error: "Bad request." }); }
  if (put.protocol !== "https:" || !BRAND_HOST.test(put.hostname)) return json(res, 400, { error: "Bad request." });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "photo-"));
  try {
    const f = path.join(dir, "in"), o = path.join(dir, "out.jpg");
    try { await impl.download(String(body.url || ""), f, 0, undefined, 12 * 1024 * 1024); }
    catch (e) { return json(res, 400, { error: /too large/i.test(e.message) ? "That photo is too large (12 MB at most)." : "Could not open that link. Make sure it is public and a direct link to the photo." }); }
    const kinds = await kindProbe(f);
    if (!/video/.test(kinds)) return json(res, 400, { error: "That link is not a picture. Use a link to a jpg, png or webp image." });
    try { await ffmpeg(["-y", "-i", f, "-frames:v", "1", "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", o]); }
    catch { return json(res, 400, { error: "That picture could not be read." }); }
    const r = await fetch(put, { method: "PUT", body: fs.readFileSync(o) });
    if (!r.ok) return json(res, 502, { error: "Could not save the photo. Try again." });
    json(res, 200, { ok: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/")) { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("AUCTIFEX Clips server is running"); }
    if (!authorised(req)) return json(res, 401, { error: "Not allowed." });
    if (await jobRoutes(req, res)) return;
    if (res.writableEnded) return;
    if (req.method === "POST" && req.url === "/cut") return await cut(req, res);
    if (req.method === "POST" && req.url === "/analyze") return await analyze(req, res);
    if (req.method === "POST" && req.url === "/brand-fetch") return await brandFetchRoute(req, res);
    if (req.method === "POST" && req.url === "/photo-fetch") return await photoFetchRoute(req, res);
    json(res, 404, { error: "Not found." });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: "Something went wrong." });
  }
});
if (require.main === module) {
  server.listen(PORT, () => console.log("Clips server on " + PORT));
  // This server's ffmpeg may be older than the one the styles were written on: switch off anything it cannot do
  fx.selfTest(a => ffmpeg(a)).then(b => console.log(b.length ? "Styles switched off on this server: " + b.join(", ") : "All styles work on this server."), e => console.error("Style self-test failed:", e.message));
}

module.exports = { cleanStyle, photos, fx, server, cleanMoments, cleanReel, cleanReels, cutParts, getSource, impl, friendlyYtError, SOCIAL_HOST, brandPass, hasAudio };
