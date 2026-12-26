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

async function download(rawUrl, dest, hops = 0) {
  if (hops > 4) throw new Error("Too many redirects.");
  const u = await checkUrl(rawUrl);
  return new Promise((resolve, reject) => {
    const req = https.get(u, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(download(new URL(res.headers.location, u).toString(), dest, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error("Could not download the video (" + res.statusCode + ").")); }
      let size = 0;
      const out = fs.createWriteStream(dest);
      res.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_SOURCE_BYTES) { req.destroy(new Error("The video file is too large.")); }
      });
      res.pipe(out);
      out.on("finish", () => resolve(size));
      out.on("error", reject);
    });
    req.setTimeout(30000, () => req.destroy(new Error("The download timed out.")));
    req.on("error", reject);
  });
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", d => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => p.kill("SIGKILL"), 10 * 60 * 1000);
    p.on("close", code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error("Cutting failed: " + err.split("\n").slice(-3).join(" "))); });
  });
}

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
const MAX_SOURCE_SECONDS = 30 * 60;

function mmss(n) { n = Math.round(n); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }

// Turns the model's answer into safe, sorted, non-overlapping moments
function cleanMoments(raw, duration, count, maxLen) {
  let list;
  try { list = JSON.parse(raw); } catch { const m = String(raw).match(/\[[\s\S]*\]/); try { list = m && JSON.parse(m[0]); } catch { list = null; } }
  if (list && !Array.isArray(list) && Array.isArray(list.moments)) list = list.moments;
  if (!Array.isArray(list)) throw new Error("The AI answer could not be read. Try again.");
  const out = [];
  for (const m of list) {
    let start = Number(m.start), end = Number(m.end);
    if (!(start >= 0) || !(end > start) || start >= duration) continue;
    end = Math.min(end, duration, start + maxLen);
    if (end - start < 8) continue;
    if (out.some(o => start < o.end && end > o.start)) continue;
    out.push({
      start: Math.round(start), end: Math.round(end),
      title: String(m.title || "").slice(0, 90),
      summary: String(m.summary || "").slice(0, 300),
      tags: (Array.isArray(m.tags) ? m.tags : []).map(t => String(t).replace(/[^\p{L}\p{N}_]/gu, "")).filter(Boolean).slice(0, 8),
      score: Math.max(0, Math.min(10, Number(m.score) || 0))
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, count).sort((a, b) => a.start - b.start);
}

async function askGemini(audioB64, duration, count, maxLen) {
  const prompt =
    "You are an editor making short social media clips from this recording (" + mmss(duration) + " long). " +
    "Listen to it and pick the " + count + " most interesting, shareable moments: strong opinions, stories, surprising facts, useful tips, emotional or funny moments. " +
    "Each clip must start at the beginning of a thought and end at the end of one, be between 20 and " + maxLen + " seconds, and must not overlap another. " +
    "Give start and end in seconds from the beginning of the recording. " +
    "Reply with only a JSON array. Each item: {\"start\":number,\"end\":number,\"title\":short catchy title,\"summary\":one or two sentences for a caption,\"tags\":[3 to 6 hashtag words without #],\"score\":1-10 how likely it is to do well}. " +
    "Write the title, summary and tags in the language spoken in the recording.";
  const r = await fetch(GEMINI_BASE + "/v1beta/models/" + GEMINI_MODEL + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "audio/mp3", data: audioB64 } }, { text: prompt }] }],
      generationConfig: { temperature: 0.4, responseMimeType: "application/json", maxOutputTokens: 4096 }
    })
  });
  if (!r.ok) throw new Error("The AI service is busy (" + r.status + "). Try again.");
  const data = await r.json();
  return (data.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
}

async function analyze(req, res) {
  const body = await readBody(req);
  const count = Math.max(1, Math.min(6, parseInt(body.count, 10) || 3));
  const maxLen = Math.max(20, Math.min(MAX_CLIP_SECONDS, parseInt(body.maxSeconds, 10) || 60));
  const maxMinutes = Math.max(1, Math.min(30, parseInt(body.maxMinutes, 10) || 30));
  if (!GEMINI_KEY) return json(res, 500, { error: "The AI key is not set on the server." });
  if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." });
  running++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "an-"));
  try {
    const src = path.join(dir, "source");
    const audio = path.join(dir, "audio.mp3");
    await download(String(body.url || ""), src);
    const duration = await probeSeconds(src);
    if (duration > MAX_SOURCE_SECONDS) return json(res, 400, { error: "Videos can be at most 30 minutes." });
    if (Math.ceil(duration / 60) > maxMinutes) return json(res, 400, { error: "This video is " + Math.ceil(duration / 60) + " minutes long, which is more than your credits cover." });
    await ffmpeg(["-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", audio]);
    const b64 = fs.readFileSync(audio).toString("base64");
    const moments = cleanMoments(await askGemini(b64, duration, count, maxLen), duration, count, maxLen);
    if (!moments.length) return json(res, 422, { error: "No clear moments were found in this video." });
    json(res, 200, { duration: Math.ceil(duration), minutes: Math.ceil(duration / 60), moments });
  } catch (e) {
    json(res, 400, { error: e.message });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    running--;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", c => { data += c; if (data.length > 20000) { reject(new Error("Request too large.")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("Bad request.")); } });
  });
}

async function cut(req, res) {
  const body = await readBody(req);
  const start = Number(body.start), end = Number(body.end);
  if (!(start >= 0) || !(end > start)) return json(res, 400, { error: "Give a start and end time in seconds." });
  if (end - start > MAX_CLIP_SECONDS) return json(res, 400, { error: "A clip can be at most 3 minutes." });
  if (running >= MAX_JOBS) return json(res, 429, { error: "The server is busy. Try again in a minute." });
  running++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-"));
  try {
    const src = path.join(dir, "source");
    const out = path.join(dir, "clip.mp4");
    await download(String(body.url || ""), src);
    const vf = body.vertical ? ["-vf", "crop=ih*9/16:ih,scale=720:1280"] : [];
    await ffmpeg(["-y", "-ss", String(start), "-i", src, "-t", String(end - start), ...vf,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", out]);
    const stat = fs.statSync(out);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size });
    fs.createReadStream(out).pipe(res).on("close", () => fs.rmSync(dir, { recursive: true, force: true }));
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    json(res, 400, { error: e.message });
  } finally {
    running--;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/")) { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("AUCTIFEX Clips server is running"); }
    if (!authorised(req)) return json(res, 401, { error: "Not allowed." });
    if (req.method === "POST" && req.url === "/cut") return await cut(req, res);
    if (req.method === "POST" && req.url === "/analyze") return await analyze(req, res);
    json(res, 404, { error: "Not found." });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: "Something went wrong." });
  }
});
if (require.main === module) server.listen(PORT, () => console.log("Clips server on " + PORT));

module.exports = { cleanMoments };
