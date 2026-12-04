const express = require("express");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const dns = require("node:dns/promises");
const net = require("node:net");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";
const MAX_BYTES = 500 * 1024 * 1024;
const MAX_REDIRECTS = 5;

app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function ipv4ToInt(ip) {
  return ip.split(".").reduce((n, part) => ((n << 8) | Number(part)) >>> 0, 0);
}
function inV4(ip, base, bits) {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}
function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) {
    const blocked = [
      ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
      ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
      ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16],
      ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
      ["224.0.0.0", 4], ["240.0.0.0", 4]
    ];
    return !blocked.some(([base, bits]) => inV4(ip, base, bits));
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower.startsWith("::ffff:")) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) return isPublicIp(mapped);
    }
    // Permit globally routable 2000::/3 only; block loopback, link-local,
    // unique-local, IPv4-compatible and documentation ranges.
    return lower.startsWith("2") || lower.startsWith("3");
  }
  return false;
}

async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("Local and private network URLs are not allowed.");
  }
  const literalFamily = net.isIP(host);
  if (literalFamily) {
    if (!isPublicIp(host)) throw new Error("Private or reserved IP addresses are not allowed.");
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some((record) => !isPublicIp(record.address))) {
    throw new Error("This hostname does not resolve exclusively to public IP addresses.");
  }
}

async function fetchVideo(urlString, destination) {
  let current = new URL(urlString);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    if (!["http:", "https:"].includes(current.protocol)) {
      throw new Error("Only HTTP and HTTPS video URLs are supported.");
    }
    if (current.username || current.password) {
      throw new Error("URLs containing usernames or passwords are not accepted.");
    }
    await assertPublicHost(current.hostname);

    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(90000),
      headers: { "User-Agent": "NerizpsYTMP3/1.0", "Accept": "video/*,application/octet-stream;q=0.9,*/*;q=0.1" }
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("The video host returned an invalid redirect.");
      if (redirects === MAX_REDIRECTS) throw new Error("Too many redirects from the video host.");
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`The video host returned HTTP ${response.status}.`);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html") || contentType.includes("application/json")) {
      throw new Error("That URL points to a webpage or API response, not a direct video file.");
    }
    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_BYTES) throw new Error("The source video exceeds the 500 MB limit.");

    if (!response.body) throw new Error("The video host returned an empty response.");
    const file = await fs.open(destination, "w");
    let total = 0;
    try {
      for await (const chunk of response.body) {
        total += chunk.length;
        if (total > MAX_BYTES) throw new Error("The source video exceeds the 500 MB limit.");
        await file.write(chunk);
      }
    } finally {
      await file.close();
    }
    if (total === 0) throw new Error("The video URL returned an empty file.");
    return { bytes: total, contentType };
  }
  throw new Error("Could not follow the video URL redirects.");
}

function runFfmpeg(inputPath, outputPath, bitrate) {
  return new Promise((resolve, reject) => {
    const args = [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", inputPath, "-vn",
      "-map", "0:a:0", "-codec:a", "libmp3lame",
      "-b:a", bitrate, "-ar", "44100",
      "-f", "mp3", outputPath
    ];
    const child = spawn(FFMPEG_PATH, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); if (stderr.length > 12000) stderr = stderr.slice(-12000); });
    child.on("error", (error) => {
      if (error.code === "ENOENT") reject(new Error("FFmpeg was not found. Install FFmpeg and make sure it is on your PATH, or set FFMPEG_PATH."));
      else reject(error);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 5 * 60 * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || "FFmpeg could not convert this video. It may contain no audio track or use an unsupported codec."));
    });
  });
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "NerizpsYTMP3" }));

app.post("/api/convert", async (req, res) => {
  const { url, bitrate } = req.body || {};
  const allowedBitrates = new Set(["128k", "192k", "256k", "320k"]);
  if (typeof url !== "string" || url.length > 2048) {
    return res.status(400).json({ error: "Please provide a valid direct video URL." });
  }
  if (!allowedBitrates.has(bitrate)) {
    return res.status(400).json({ error: "Choose a supported MP3 bitrate." });
  }

  let parsed;
  try {
    parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
  } catch {
    return res.status(400).json({ error: "Only valid HTTP or HTTPS video URLs are supported." });
  }

  const id = randomUUID();
  const tempDir = path.join(os.tmpdir(), `nerizps-${id}`);
  const inputPath = path.join(tempDir, "source-video");
  const outputPath = path.join(tempDir, "audio.mp3");
  try {
    await fs.mkdir(tempDir, { recursive: true });
    await fetchVideo(parsed.href, inputPath);
    await runFfmpeg(inputPath, outputPath, bitrate);
    const stat = await fs.stat(outputPath);
    if (!stat.size) throw new Error("FFmpeg produced an empty audio file.");
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", 'attachment; filename="nerizps-audio.mp3"');
    res.sendFile(outputPath, async (error) => {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      if (error && !res.headersSent) res.status(500).json({ error: "Could not send the converted MP3." });
    });
  } catch (error) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    console.error(`[convert ${id}]`, error.message);
    if (!res.headersSent) res.status(400).json({ error: error.message || "Conversion failed." });
  }
});

app.listen(PORT, () => {
  console.log(`NerizpsYTMP3 running at http://localhost:${PORT}`);
});
