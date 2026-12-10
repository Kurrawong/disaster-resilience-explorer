// Static server for the Area Brief and its stacks. It answers HTTP Range as blob storage does.
//
//   node serve/server.mjs --site web/dist --data <release dir> --stacks <stacks dir> --api <sqlib front> [--study <study.sh>]
//        [--port 3070] [--host 127.0.0.1] [--rtt-ms 50] [--mbps 20] [--blob <url>] [--blob-label "Front Door"] [--log requests.jsonl]
//
// Routes:
//   /data/<file>     the release directory (SOP, cells, prov.json, manifest.json)
//   /stacks/<file>   the stacks directory (stacks.json, tiles/, gnaf/, stats/)
//   /api/<path>      forwarded to --api (sqlib), so the page needs no CORS
//   /link/<route>    the same three, over an emulated link: one round trip (--rtt-ms, default 50)
//                    before each response and one shared bandwidth budget (--mbps, default 20)
//   POST /study/weights  a GeoJSON study area in, its SA1 shares out: runs pattern/study/study.sh
//                    (--study, with PATTERN_REL, STATS, GNAF, SQLIB and PIPELINE_COMMIT from the
//                    environment, and HOME from STUDY_HOME) and answers { nt, report, ms }
//   /origins.json    the origins the strip offers: local, the emulated link, and --blob if given
//                    (a base URL that holds data/ and stacks/; the KG stays local)
//   /<other>         the built page (web/dist); cacheable, as a static host serves it
// Data is never cached, so every run reads cold. Range "bytes=a-b", "a-", "-n" get 206; an
// unsatisfiable range 416; a multi-range request the whole file (200), as blob storage does.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import os from "node:os";
import { execFile } from "node:child_process";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? [...acc, [v.slice(2), a[i + 1]?.startsWith("--") ? "1" : a[i + 1]]] : acc), []),
);
const site = path.resolve(args.site || "web/dist");
const roots = { data: path.resolve(args.data), stacks: path.resolve(args.stacks) };
const port = Number(args.port ?? 3070);
const host = args.host || "127.0.0.1";
const rttMs = Number(args["rtt-ms"] ?? 50);
const bytesPerMs = (Number(args.mbps ?? 20) * 1e6) / 8 / 1000;
const api = args.api ? new URL(args.api) : null;
const logPath = args.log || null;
const studyScript = args.study ? path.resolve(args.study) : null;

for (const [k, d] of Object.entries(roots)) if (!fs.existsSync(d)) { console.error(`--${k} ${d} does not exist`); process.exit(1); }

const origins = [
  { id: "local", label: "Local", data: "./data/", stacks: "./stacks/", api: "./api" },
  { id: "link", label: `Local, ${rttMs} ms ${args.mbps ?? 20} Mbit/s`, data: "./link/data/", stacks: "./link/stacks/", api: "./link/api" },
];
if (args.blob) {
  const b = args.blob.replace(/\/?$/, "/");
  origins.push({ id: "blob", label: args["blob-label"] || "Blob storage", data: b + "data/", stacks: b + "stacks/", api: "./api" });
}

let linkFreeAt = 0;
function reserve(n) {
  const now = performance.now();
  const start = Math.max(now, linkFreeAt);
  linkFreeAt = start + n / bytesPerMs;
  return linkFreeAt - now;
}
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".parquet": "application/vnd.apache.parquet",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ".pmtiles": "application/vnd.pmtiles", ".fgb": "application/octet-stream", ".gz": "application/gzip",
};
const gzCache = new Map();

async function send(res, body, slow) {
  if (!slow) return void res.end(body);
  for (let i = 0; i < body.length; i += 65536) {
    const chunk = body.subarray(i, i + 65536);
    await sleep(reserve(chunk.length));
    if (!res.write(chunk)) await new Promise((r) => res.once("drain", r));
  }
  res.end();
}

/** Only the hashed build output under assets/ is immutable. Everything else of the page, such as
 *  index.html and the hazard areas (areas/index.json), changes under the same name, so the browser
 *  asks for it again on each load. */
function cacheControl(file) {
  return /[\\/]assets[\\/]/.test(file) ? "public, max-age=31536000, immutable" : "no-cache";
}

async function serveFile(req, res, file, cacheable, slow, rec) {
  let st;
  try {
    st = fs.statSync(file);
    if (!st.isFile()) throw new Error("not a file");
  } catch {
    res.writeHead(404, { "Content-Length": 0, "Access-Control-Allow-Origin": "*" });
    res.end();
    return Object.assign(rec, { status: 404, bytes: 0 });
  }
  const size = st.size;
  let start = 0, end = size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.range || "").trim());
  if (m && (m[1] || m[2])) {
    if (m[1] === "") [start, end] = [Math.max(0, size - Number(m[2])), size - 1];
    else [start, end] = [Number(m[1]), m[2] ? Math.min(Number(m[2]), size - 1) : size - 1];
    if (start >= size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}`, "Content-Length": 0, "Access-Control-Allow-Origin": "*" });
      res.end();
      return Object.assign(rec, { status: 416, bytes: 0 });
    }
    status = 206;
  }
  const type = TYPES[path.extname(file)] || "application/octet-stream";
  if (cacheable && status === 200 && /\.(js|mjs|css|html|json|svg|ttf|wasm)$/.test(file) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    // Keyed by modification time too, so a file written again (areas/index.json) is not served stale.
    const key = `${file}|${st.mtimeMs}`;
    let gz = gzCache.get(key);
    if (!gz) gzCache.set(key, (gz = zlib.gzipSync(fs.readFileSync(file), { level: 6 })));
    res.writeHead(200, { "Content-Type": type, "Content-Encoding": "gzip", "Content-Length": gz.length, "Vary": "Accept-Encoding",
      "ETag": `"${st.ino.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}-gz"`, "Cache-Control": cacheControl(file) });
    if (req.method === "HEAD") res.end();
    else await send(res, gz, slow);
    return Object.assign(rec, { status: 200, bytes: gz.length, gzip: true });
  }
  const len = end - start + 1;
  const headers = {
    "Content-Type": type, "Content-Length": len, "Accept-Ranges": "bytes",
    "ETag": `"${st.ino.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}-${size.toString(16)}"`,
    "Last-Modified": st.mtime.toUTCString(),
    "Cache-Control": cacheable ? cacheControl(file) : "no-store",
    "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Content-Range, Content-Length, ETag", "Timing-Allow-Origin": "*",
  };
  if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  res.writeHead(status, headers);
  if (req.method === "HEAD" || len === 0) {
    res.end();
    return Object.assign(rec, { status, bytes: 0 });
  }
  const stream = fs.createReadStream(file, { start, end, highWaterMark: 64 * 1024 });
  if (slow) {
    for await (const chunk of stream) {
      await sleep(reserve(chunk.length));
      if (!res.write(chunk)) await new Promise((r) => res.once("drain", r));
    }
    res.end();
  } else await pipeline(stream, res);
  return Object.assign(rec, { status, bytes: len });
}

/** Weights for one study area: the posted GeoJSON through study.sh, one run at a time. */
let studyQueue = Promise.resolve();
const MAX_VERTICES = 100000, MAX_KM2 = 2e6, MAX_WAITING = 3, STUDY_TIMEOUT_MS = 120000;
let studyWaiting = 0;

/** Vertices and area in km² of a FeatureCollection's polygons, on a sphere; null with none. */
function areaSize(geo) {
  const R = 6371.0088, rad = Math.PI / 180;
  const ring = (r) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += (r[i + 1][0] - r[i][0]) * rad * (2 + Math.sin(r[i][1] * rad) + Math.sin(r[i + 1][1] * rad)); return Math.abs((s * R * R) / 2); };
  let km2 = 0, vertices = 0, polys = 0;
  for (const f of geo.features) {
    const g = f?.geometry;
    const list = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
    for (const p of list) { polys++; p.forEach((r, i) => { km2 += i ? -ring(r) : ring(r); vertices += r.length; }); }
  }
  return polys ? { km2, vertices } : null;
}

async function studyWeights(req, res, rec) {
  const reply = (status, obj) => {
    let buf = Buffer.from(JSON.stringify(obj));
    const h = { "Content-Type": "application/json", "Cache-Control": "no-store" };
    if (/\bgzip\b/.test(req.headers["accept-encoding"] || "")) { buf = zlib.gzipSync(buf, { level: 4 }); h["Content-Encoding"] = "gzip"; }
    h["Content-Length"] = buf.length;
    res.writeHead(status, h);
    res.end(buf);
    return Object.assign(rec, { status, bytes: buf.length });
  };
  if (!studyScript) return reply(501, { error: "no --study" });
  const parts = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 4e6) return reply(413, { error: "area over 4 MB" });
    parts.push(c);
  }
  let geo;
  try {
    geo = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (geo?.type !== "FeatureCollection" || !geo.features?.length) throw new Error("not a FeatureCollection with features");
  } catch (e) {
    return reply(400, { error: String(e.message || e) });
  }
  // Limits, so one request cannot hold the machine (decision demo-hybrid-reads-server-writes-browser).
  // The Cyclone Yasi area is 492,236 km² in 68 vertices; Queensland is about 1.73 million km².
  const size = areaSize(geo);
  if (!size) return reply(400, { error: "no Polygon or MultiPolygon features" });
  if (size.vertices > MAX_VERTICES) return reply(413, { error: `area over ${MAX_VERTICES} vertices` });
  if (size.km2 > MAX_KM2) return reply(413, { error: `area over ${MAX_KM2} km²` });
  if (studyWaiting >= MAX_WAITING) return reply(503, { error: "weights busy, try again" });
  studyWaiting++;
  const run = studyQueue.then(async () => {
    studyWaiting--;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "study-"));
    try {
      fs.writeFileSync(path.join(dir, "area.geojson"), JSON.stringify(geo));
      const t0 = performance.now();
      const env = { ...process.env, HOME: process.env.STUDY_HOME || process.env.HOME };
      await new Promise((resolve, reject) => execFile("bash", [studyScript, path.join(dir, "area.geojson"), path.join(dir, "out")],
        { env, maxBuffer: 16e6, timeout: STUDY_TIMEOUT_MS }, (e, _o, err) => (e ? reject(new Error(String(err || e.message).trim().split("\n").slice(-3).join(" "))) : resolve())));
      const ms = Math.round(performance.now() - t0);
      const nt = fs.readFileSync(path.join(dir, "out", "area.nt"), "utf8");
      const report = JSON.parse(fs.readFileSync(path.join(dir, "out", "report.json"), "utf8"));
      return { nt, report, ms, pipelineCommit: process.env.PIPELINE_COMMIT || null };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  studyQueue = run.catch(() => {});
  try {
    return reply(200, await run);
  } catch (e) {
    return reply(500, { error: String(e.message || e) });
  }
}

async function proxyApi(req, res, rest, slow, rec) {
  if (!api) {
    res.writeHead(502, { "Content-Type": "text/plain" });
    res.end("no --api");
    return Object.assign(rec, { status: 502, bytes: 0 });
  }
  const target = new URL(rest || "/", api);
  const body = await new Promise((resolve) => {
    const parts = [];
    req.on("data", (c) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
  });
  // Ask for gzip only: fetch decodes gzip, and the front door may otherwise answer in zstd.
  const headers = { ...req.headers, host: target.host, "accept-encoding": "gzip" };
  const upstream = await fetch(target, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body }).catch((e) => ({ error: e }));
  if (upstream.error) {
    res.writeHead(502, { "Content-Type": "text/plain" });
    res.end(String(upstream.error.message || upstream.error));
    return Object.assign(rec, { status: 502, bytes: 0 });
  }
  // fetch decompresses; send gzip again when the browser asks, as the front door does.
  let buf = Buffer.from(await upstream.arrayBuffer());
  const out = {};
  for (const [k, v] of upstream.headers) if (!["content-encoding", "content-length", "transfer-encoding", "connection"].includes(k)) out[k] = v;
  if (/\bgzip\b/.test(req.headers["accept-encoding"] || "") && buf.length > 1024) {
    buf = zlib.gzipSync(buf, { level: 4 });
    out["content-encoding"] = "gzip";
  }
  out["content-length"] = buf.length;
  out["cache-control"] = "no-store";
  res.writeHead(upstream.status, out);
  await send(res, buf, slow);
  return Object.assign(rec, { status: upstream.status, bytes: buf.length });
}

const server = http.createServer(async (req, res) => {
  const t0 = performance.now();
  const url = new URL(req.url, "http://x");
  let p = decodeURIComponent(url.pathname);
  const rec = { t: Date.now(), method: req.method, path: p, range: req.headers.range || null };
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Range", "Access-Control-Allow-Methods": "GET, HEAD" });
      return void res.end();
    }
    const slow = p.startsWith("/link/");
    if (slow) {
      p = p.slice(5);
      await sleep(rttMs);
    }
    const m = /^\/(data|stacks|api)(\/.*)?$/.exec(p);
    if (p === "/study/weights" && req.method === "POST") await studyWeights(req, res, rec);
    else if (p === "/origins.json") {
      const body = Buffer.from(JSON.stringify(origins));
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": body.length });
      res.end(body);
    } else if (m?.[1] === "api") await proxyApi(req, res, (m[2] || "/") + url.search, slow, rec);
    else if (m) {
      const root = roots[m[1]];
      const file = path.resolve(root, (m[2] || "").replace(/^\/+/, ""));
      await serveFile(req, res, file.startsWith(root + path.sep) ? file : "/nonexistent", false, slow, rec);
    } else {
      const rel = p.replace(/^\/+/, "") || "index.html";
      const file = path.resolve(site, rel);
      await serveFile(req, res, file.startsWith(site + path.sep) ? file : "/nonexistent", rel !== "index.html" && rel !== "sw.js", slow, rec);
    }
  } catch (e) {
    rec.status = rec.status || 500;
    rec.error = String(e?.message || e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
  rec.ms = Math.round((performance.now() - t0) * 10) / 10;
  if (logPath) fs.appendFileSync(logPath, JSON.stringify(rec) + "\n");
});
server.keepAliveTimeout = 60000;
server.listen(port, host, () => console.log(`listening ${server.address().port}`));
