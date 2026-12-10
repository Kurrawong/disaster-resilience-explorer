// Timings per display stack: a fresh headless Chromium per run opens the Area Brief on one stack,
// waits for first paint, moves through a fixed path of views, and runs three searches. Each step's
// time and bytes come from the page's metrics events (adapter.ts Metric), so every engine is
// measured the same way. Writes measure/results.json; render.mjs makes the tables.
//
//   node measure/measure.mjs --data <release dir> --stacks-dir <stacks dir> --api <sqlib front>
//        [--runs 3] [--origin link|local|blob] [--blob <url> [--blob-label "Front Door"]] [--rtt-ms 50] [--mbps 20] [--only maplibre/sop,arcgis/sop] [--gpu] [--overview cells|areas] [--site <dist dir>] [--path <path.json>] [--out results-x.json]
//
// Origin "link" (default) is the emulated link of serve/server.mjs: one round trip per request
// (--rtt-ms, default 50) and one shared bandwidth budget (--mbps, default 20), the design's test
// condition. "local" is loopback with no limit.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] == null ? "1" : all[i + 1]]] : a), []));
const { chromium } = await import(process.env.PLAYWRIGHT_FROM ? path.join(process.env.PLAYWRIGHT_FROM, "index.mjs") : "playwright");

const STACKS = [
  { engine: "maplibre", source: "sop" },
  { engine: "arcgis", source: "sop" },
];
const key = (s) => `${s.engine}/${s.source}`;
const only = args.only ? new Set(args.only.split(",")) : null;
// A page built without ARCGIS=1 has no ArcGIS engine (it would draw MapLibre): skip those stacks.
const site = args.site || path.join(root, "web/dist");
const hasArcgis = fs.existsSync(path.join(site, "arcgis-assets"));
const stacks = STACKS.filter((s) => (!only || only.has(key(s)) || only.has(`${s.engine}/${s.source}`)) && (s.engine !== "arcgis" || hasArcgis));
if (!hasArcgis && STACKS.some((s) => s.engine === "arcgis" && (!only || only.has(key(s))))) console.log("no ArcGIS in this build (ARCGIS=1): arcgis stacks skipped");
const runs = Number(args.runs || 3);
// --blob <url>: a base URL that holds data/ and stacks/ (blob storage, or a CDN in front of it).
// It sets the origin to "blob"; the KG stays local.
const origin = args.origin || (args.blob ? "blob" : "link");
if (origin === "blob" && !args.blob) throw new Error("--origin blob needs --blob <url>");
const rttMs = Number(args["rtt-ms"] ?? 50);
const mbps = Number(args.mbps ?? 20);

// --path <file>: another path (start, views, searches, address views, budget), for a release
// built from some states only (measure/paths/act-tas.json). The default is the national path below.
const PATH = args.path ? JSON.parse(fs.readFileSync(path.resolve(args.path), "utf8")) : {};
const AUS = PATH.start ?? { xmin: 112, ymin: -44.5, xmax: 154.5, ymax: -9.5 };
// The path: views a planner or responder opens, from region to street. Level "auto" draws SA4 to
// Mesh Blocks by zoom.
const VIEWS = PATH.views ?? [
  { id: "sydney-region", bbox: { xmin: 150.5, ymin: -34.3, xmax: 151.5, ymax: -33.5 } },
  { id: "sydney-pan-east", bbox: { xmin: 150.8, ymin: -34.3, xmax: 151.8, ymax: -33.5 } },
  { id: "parramatta-mb", bbox: { xmin: 150.97, ymin: -33.84, xmax: 151.05, ymax: -33.79 } },
  { id: "parramatta-pan", bbox: { xmin: 151.02, ymin: -33.84, xmax: 151.1, ymax: -33.79 } },
  { id: "melbourne-sa1", bbox: { xmin: 144.7, ymin: -38.0, xmax: 145.2, ymax: -37.6 } },
  { id: "perth-jump", bbox: { xmin: 115.6, ymin: -32.2, xmax: 116.1, ymax: -31.8 } },
];
const SEARCHES = PATH.searches ?? [
  { id: "text-north, Australia", at: AUS, q: "north", types: [] },
  { id: "mb, Melbourne", at: { xmin: 144.9, ymin: -37.86, xmax: 145.02, ymax: -37.78 }, q: "", types: ["mb"] },
  // Over the hit budget (20,000 in view), so the map draws counts per cell.
  { id: "mb, Sydney region", at: { xmin: 150.5, ymin: -34.3, xmax: 151.5, ymax: -33.5 }, q: "", types: ["mb"] },
];
// Address points (G-NAF): the address list open at street zoom, then each view. Empty by default.
const ADDRESS_VIEWS = PATH.addresses ?? [];


async function startServer() {
  // Port 0: the system picks a free port, and the server prints it.
  const srv = spawn(process.execPath, [path.join(root, "serve/server.mjs"), "--site", site, "--data", args.data, "--stacks", args["stacks-dir"], "--api", args.api, "--port", "0", "--rtt-ms", String(rttMs), "--mbps", String(mbps), ...(args.blob ? ["--blob", args.blob, "--blob-label", args["blob-label"] || "Blob storage"] : [])], { stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise((resolve, reject) => {
    srv.stdout.on("data", (d) => { const m = /listening (\d+)/.exec(String(d)); if (m) resolve(Number(m[1])); });
    srv.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  return { srv, base: `http://127.0.0.1:${port}/` };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitMetric(page, kind, after, timeout = 120000, styled = false) {
  const t0 = Date.now();
  for (;;) {
    const m = await page.evaluate(([k, a, st]) => (window.__brief?.metrics ?? []).find((x) => x.kind === k && x.at > a && (!st || x.detail?.mode !== "none")) ?? null, [kind, after, styled]);
    if (m) return m;
    if (Date.now() - t0 > timeout) throw new Error(`no ${kind} metric within ${timeout / 1000} s`);
    await sleep(100);
  }
}

const now = (page) => page.evaluate(() => performance.now());

async function oneRun(browser, base, stack) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const qs = new URLSearchParams({ ...stack, origin, level: "auto", at: [AUS.xmin, AUS.ymin, AUS.xmax, AUS.ymax].join(","), ...(args.overview ? { overview: args.overview } : {}), ...(PATH.budget ? { budget: String(PATH.budget) } : {}) });
  const out = { stack: key(stack), steps: [], errors };
  try {
    await page.goto(`${base}?${qs}`, { waitUntil: "load" });
    const paint = await waitMetric(page, "paint", -1);
    const webgl = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
    });
    out.webgl = webgl;
    out.steps.push({ id: "first paint, Australia", ...pick(paint) });
    await page.evaluate(() => window.__brief.hitsDone);
    for (const v of VIEWS) {
      const t = await now(page);
      await page.evaluate((b) => window.__brief.adapter.goTo(b), v.bbox);
      const m = await waitMetric(page, "draw", t);
      out.steps.push({ id: v.id, ...pick(m) });
      await sleep(300);
    }
    for (const s of SEARCHES) {
      let t = await now(page);
      await page.evaluate((b) => window.__brief.adapter.goTo(b), s.at);
      await waitMetric(page, "draw", t).catch(() => null);
      await sleep(300);
      t = await now(page);
      const kg0 = await page.evaluate(() => window.__brief.kg.calls.length);
      await page.evaluate(({ q, types }) => {
        const S = window.__brief.state;
        S.q = q;
        S.types = new Set(types);
        document.querySelector("#q").value = q;
        if (types.length === 1) document.querySelector(`[data-l="${types[0]}"]`)?.click();
        return null;
      }, s);
      await page.evaluate(() => window.dispatchEvent(new Event("brief-refresh")));
      // A late answer of the previous refresh can clear the map; wait for the styled hits.
      const m = await waitMetric(page, "hits", t, 120000, true);
      const view = await page.evaluate(() => window.__brief.view);
      const kg = await page.evaluate((k) => window.__brief.kg.calls.slice(k), kg0);
      out.steps.push({ id: `hits: ${s.id}`, ...pick(m), regime: view.regime, inView: view.inView, kgMs: Math.round(kg.reduce((a, c) => a + c.ms, 0)), kgCalls: kg.length });
      await page.evaluate(() => {
        const S = window.__brief.state;
        S.q = "";
        S.types = new Set();
        document.querySelector("#q").value = "";
      });
      const tc = await now(page);
      await page.evaluate(() => window.dispatchEvent(new Event("brief-refresh")));
      await waitMetric(page, "hits", tc).catch(() => null);
      await sleep(500);
    }
    if (ADDRESS_VIEWS.length && (await page.evaluate(() => !!window.__map))) {
      // Every assignment of addressPoints is a points draw (adapter setAddresses): count them and
      // keep the time of the last one; the map's idle events give when it was on screen.
      await page.evaluate(() => {
        const b = window.__brief;
        let v = b.addressPoints;
        window.__ap = { n: 0, at: 0 };
        Object.defineProperty(b, "addressPoints", { get: () => v, set: (x) => { v = x; window.__ap.n++; window.__ap.at = performance.now(); window.__ap.first ??= window.__ap.at; } });
        window.__idles = [];
        window.__map.on("idle", () => window.__idles.push(performance.now()));
        b.state.list = "addresses";
        window.dispatchEvent(new Event("brief-refresh"));
      });
      await sleep(1000);
      for (const v of ADDRESS_VIEWS) {
        const t = await now(page);
        const n0 = await page.evaluate(() => { window.__ap.first = null; return window.__ap.n; });
        await page.evaluate((b) => window.__brief.adapter.goTo(b), v.bbox);
        const m = await waitMetric(page, "draw", t);
        // ms: from the move to the first idle map after the first points draw. settledMs: the same
        // for the last points draw, once none has followed for 800 ms (a refresh draws them again).
        const r = await page.evaluate(async (n0) => {
          const t0 = performance.now();
          while (performance.now() - t0 < 15000 && !(window.__ap.n > n0 && performance.now() - window.__ap.at > 800)) await new Promise((r) => setTimeout(r, 10));
          if (window.__ap.n === n0) return null;
          let idle = window.__idles.find((x) => x >= window.__ap.at);
          if (idle == null) idle = await new Promise((r) => window.__map.once("idle", () => r(performance.now())));
          const firstIdle = window.__idles.find((x) => x >= window.__ap.first) ?? idle;
          return { first: Math.max(firstIdle, window.__ap.first), end: Math.max(idle, window.__ap.at), draws: window.__ap.n - n0, points: window.__brief.addressPoints };
        }, n0);
        if (!r) throw new Error(`addresses: ${v.id}: no points drawn (is the view at zoom 14 or more?)`);
        out.steps.push({ id: `addresses: ${v.id}`, ...pick(m), ms: Math.round(r.first - t), settledMs: Math.round(r.end - t), drawMs: Math.round(m.ms), pointDraws: r.draws, points: r.points });
        await sleep(300);
      }
    }
    out.heapMB = await page.evaluate(() => (performance.memory?.usedJSHeapSize ?? 0) / 1e6);
  } catch (e) {
    out.failed = String(e.message || e);
  }
  out.errors.push(...(await page.evaluate(() => window.__brief?.errors ?? []).catch(() => [])));
  await ctx.close();
  return out;
}

function pick(m) {
  return { ms: Math.round(m.ms), bytes: m.bytes, requests: m.requests, codeBytes: m.codeBytes, detail: m.detail };
}

const { srv, base } = await startServer();
const launch = { headless: !args.gpu, args: args.gpu ? ["--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] };
// --out <file>: write somewhere other than measure/results.json (the README tables come from that).
const resultsPath = args.out ? path.resolve(args.out) : path.join(here, "results.json");
// With --only, the other stacks keep their earlier results.
const earlier = only && fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, "utf8")).stacks.filter((r) => !stacks.some((s) => key(s) === r.stack)) : [];
const results = { measured: new Date().toISOString(), origin, ...(args.blob ? { blob: args.blob, blobLabel: args["blob-label"] || "Blob storage" } : {}), rttMs, mbps, runs, cpus: os.cpus().length, release: JSON.parse(fs.readFileSync(path.join(args.data, "manifest.json"), "utf8")).release, stacks: [] };
try {
  for (const s of stacks) {
    const rec = { stack: key(s), runs: [] };
    for (let i = 0; i < runs; i++) {
      const browser = await chromium.launch(launch);
      results.browser ??= browser.version();
      const r = await oneRun(browser, base, s);
      await browser.close();
      rec.runs.push(r);
      console.log(`${key(s)} run ${i + 1}: ${r.failed ? "failed: " + r.failed : r.steps.map((x) => `${x.id} ${x.ms} ms`).join("; ")}`);
    }
    results.stacks.push(rec);
    const order = STACKS.map(key);
    const all = [...earlier, ...results.stacks].sort((a, b) => order.indexOf(a.stack) - order.indexOf(b.stack));
    fs.writeFileSync(resultsPath, JSON.stringify({ ...results, stacks: all }, null, 1));
  }
} finally {
  srv.kill();
}
