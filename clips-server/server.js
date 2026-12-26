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

http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true });
    if (!authorised(req)) return json(res, 401, { error: "Not allowed." });
    if (req.method === "POST" && req.url === "/cut") return await cut(req, res);
    json(res, 404, { error: "Not found." });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: "Something went wrong." });
  }
}).listen(PORT, () => console.log("Clips server on " + PORT));
