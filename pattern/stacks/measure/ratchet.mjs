// Performance ratchet for the Area Brief: compares a measure.mjs results file, or a built page,
// with a recorded baseline and exits 1 when a step got slower or heavier than the baseline allows.
// A baseline only tightens: --update keeps, per value, the lower of the baseline and the new run.
//
//   node measure/ratchet.mjs steps <results.json> <baseline.json> [--update] [--reset] [--ignore-errors <regex>]
//   node measure/ratchet.mjs bundle <web dist dir> <baseline.json> [--update] [--reset]
//
// steps: per stack and step, the median over the runs of ms, data bytes and requests. A step fails
// when its ms is above baseline × (1 + msTolerance) + msSlack, its bytes above baseline ×
// (1 + bytesTolerance) + 4 KB, or its requests above baseline + requestSlack. Timings on SwiftShader
// vary by about 20 % from run to run, so msTolerance is wide; bytes and requests are near exact.
// A run that failed, or a page error, fails the check. --ignore-errors skips the page errors that
// match, such as "^statistics:" for a slice built without the statistics release.
// bundle: the gzip size of each file the page loads before the map draws (index.html, the entry
// script and stylesheet, the MapLibre adapter chunk and worker), against baseline × 1.02.
// --reset writes the new values as the baseline, for a change that is meant to cost more (say why
// in the commit).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const [mode, input, basePath] = process.argv.slice(2);
const rest = process.argv.slice(5);
const flags = new Set(rest);
const ignore = rest.includes("--ignore-errors") ? new RegExp(rest[rest.indexOf("--ignore-errors") + 1]) : null;
if (!["steps", "bundle"].includes(mode) || !input || !basePath) {
  console.error("usage: ratchet.mjs steps|bundle <results.json|dist dir> <baseline.json> [--update] [--reset]");
  process.exit(2);
}
const LIMITS = { msTolerance: 0.35, msSlack: 60, bytesTolerance: 0.05, requestSlack: 2, bundleTolerance: 0.02 };
const med = (xs) => {
  const s = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};
const read = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null);

/** { "<stack> | <step>": { ms, bytes, requests } } from a results file, and the failures in it. */
function stepsOf(r) {
  const out = {}, broken = [];
  for (const s of r.stacks) {
    for (const run of s.runs) {
      if (run.failed) broken.push(`${s.stack}: run failed: ${run.failed}`);
      for (const e of run.errors ?? []) if (!ignore?.test(e)) broken.push(`${s.stack}: page error: ${e}`);
    }
    const ok = s.runs.filter((x) => !x.failed);
    const ids = [...new Set(ok.flatMap((x) => x.steps.map((y) => y.id)))];
    for (const id of ids) {
      const st = ok.map((x) => x.steps.find((y) => y.id === id)).filter(Boolean);
      out[`${s.stack} | ${id}`] = { ms: med(st.map((x) => x.ms)), bytes: med(st.map((x) => x.bytes)), requests: med(st.map((x) => x.requests)) };
    }
  }
  return { values: out, broken };
}

/** { "<file>": gzip bytes } for what the page loads before the map draws. */
function bundleOf(dir) {
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const files = ["index.html", "maplibre-gl-worker.mjs", ...[...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1])];
  // The MapLibre adapter chunk: the one asset that holds the adapter's own source text.
  for (const f of fs.readdirSync(path.join(dir, "assets"))) {
    if (f.startsWith("adapter-") && f.endsWith(".js") && fs.readFileSync(path.join(dir, "assets", f), "utf8").includes("maplibre-gl-worker.mjs")) files.push(`assets/${f}`);
  }
  // Hashed names change with every build; the baseline keys on the name without its hash.
  const key = (f) => f.replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, ".$1");
  return Object.fromEntries(files.map((f) => [key(f), { gzip: zlib.gzipSync(fs.readFileSync(path.join(dir, f)), { level: 9 }).length }]));
}

const now = mode === "steps" ? stepsOf(read(input)) : { values: bundleOf(input), broken: [] };
const base = read(basePath);
const fmt = (v, unit) => (v == null ? "-" : unit === "ms" ? `${Math.round(v)} ms` : unit === "bytes" ? `${(v / 1e3).toFixed(1)} KB` : String(v));

if (!base || flags.has("--reset")) {
  fs.writeFileSync(basePath, JSON.stringify({ about: "Performance ratchet baseline; measure/ratchet.mjs writes it.", mode, recorded: new Date().toISOString(), limits: LIMITS, values: now.values }, null, 1) + "\n");
  console.log(`${base ? "reset" : "wrote"} ${basePath}: ${Object.keys(now.values).length} values`);
  for (const b of now.broken) console.log(`  broken: ${b}`);
  process.exit(now.broken.length ? 1 : 0);
}

const lim = { ...LIMITS, ...base.limits };
const fails = [...now.broken], rows = [];
const allowed = (unit, b) =>
  unit === "ms" ? b * (1 + lim.msTolerance) + lim.msSlack
  : unit === "bytes" ? b * (1 + lim.bytesTolerance) + 4096
  : unit === "requests" ? b + lim.requestSlack
  : b * (1 + lim.bundleTolerance);
const units = mode === "steps" ? { ms: "ms", bytes: "bytes", requests: "requests" } : { gzip: "bytes" };
const next = structuredClone(base.values);
for (const [k, b] of Object.entries(base.values)) {
  const n = now.values[k];
  if (!n) {
    fails.push(`${k}: missing from this run`);
    continue;
  }
  for (const [f, unit] of Object.entries(units)) {
    if (b[f] == null || n[f] == null) continue;
    const limit = mode === "bundle" ? allowed("bundle", b[f]) : allowed(f, b[f]);
    const bad = n[f] > limit;
    rows.push(`${bad ? "FAIL" : "ok  "} ${k} ${f}: ${fmt(n[f], unit)} (baseline ${fmt(b[f], unit)}, limit ${fmt(limit, unit)})`);
    if (bad) fails.push(`${k} ${f}: ${fmt(n[f], unit)} > ${fmt(limit, unit)}`);
    if (n[f] < b[f]) next[k][f] = n[f];
  }
}
for (const k of Object.keys(now.values)) if (!base.values[k]) {
  rows.push(`new  ${k}`);
  next[k] = now.values[k];
}
console.log(rows.join("\n"));
if (flags.has("--update") && !fails.length) {
  fs.writeFileSync(basePath, JSON.stringify({ ...base, recorded: new Date().toISOString(), values: next }, null, 1) + "\n");
  console.log(`tightened ${basePath}`);
}
if (fails.length) {
  console.log(`\n${fails.length} over the ratchet:\n  ${fails.join("\n  ")}`);
  process.exit(1);
}
console.log(`\nall ${rows.length} values within the ratchet`);
