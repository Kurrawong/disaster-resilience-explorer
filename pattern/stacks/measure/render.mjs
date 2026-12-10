// measure/results.json -> the tables in pattern/stacks/README.md, between the generated markers.
//   node measure/render.mjs [--check]
//   node measure/render.mjs <results file>   prints the tables of another run, README unchanged
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const readme = path.join(here, "..", "README.md");
const input = process.argv.slice(2).find((a) => !a.startsWith("--"));
const r = JSON.parse(fs.readFileSync(input ? path.resolve(input) : path.join(here, "results.json"), "utf8"));
const med = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const ms = (v) => (v == null ? "n/a" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const mb = (v) => (v == null ? "n/a" : v >= 1e6 ? `${(v / 1e6).toFixed(2)} MB` : `${Math.round(v / 1e3)} KB`);
const step = (runs, id, f) => med(runs.map((x) => x.steps?.find((s) => s.id === id)).filter(Boolean).map(f));
const ids = [...new Set(r.stacks.flatMap((s) => s.runs.flatMap((x) => (x.steps ?? []).map((y) => y.id))))];
const views = ids.filter((i) => !i.startsWith("hits") && !i.startsWith("first"));
const hits = ids.filter((i) => i.startsWith("hits"));

let out = `Measured ${r.measured.slice(0, 16).replace("T", " ")} UTC, release \`${r.release}\`, ${r.browser ? `Chromium ${r.browser}` : "Chromium"}, ${r.runs} runs per stack (medians), origin \`${r.origin}\`${r.origin === "link" ? ` (${r.rttMs ?? 50} ms per request, ${r.mbps ?? 20} Mbit/s shared)` : ""}, ${r.cpus} CPUs, WebGL ${r.stacks[0]?.runs[0]?.webgl ?? "unknown"}. Each run is a fresh browser with a cold cache. Bytes are what the counting service worker saw: release files, stack files and KG answers.\n\n`;
out += "| stack | first paint | data before paint | code before paint | view draw, median of path | slowest view | data for the path | heap |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n";
for (const s of r.stacks) {
  const ok = s.runs.filter((x) => !x.failed);
  const fails = s.runs.length - ok.length;
  const per = views.map((v) => step(ok, v, (x) => x.ms));
  const pathBytes = med(ok.map((x) => x.steps.filter((y) => views.includes(y.id)).reduce((a, y) => a + y.bytes, 0)));
  out += `| ${s.stack}${fails ? ` (${fails} of ${s.runs.length} runs failed)` : ""} | ${ms(step(ok, "first paint, Australia", (x) => x.ms))} | ${mb(step(ok, "first paint, Australia", (x) => x.bytes))} | ${mb(step(ok, "first paint, Australia", (x) => x.codeBytes))} | ${ms(med(per))} | ${ms(Math.max(...per.filter((x) => x != null)))} | ${mb(pathBytes)} | ${ok.length ? `${Math.round(med(ok.map((x) => x.heapMB)))} MB` : "n/a"} |\n`;
}
out += `\nView draw per step: from the move to the first complete frame (MapLibre \`idle\`, ArcGIS view not updating). Data per step in brackets.\n\n| stack | ${views.join(" | ")} |\n| --- |${views.map(() => " ---: |").join("")}\n`;
for (const s of r.stacks) {
  const ok = s.runs.filter((x) => !x.failed);
  out += `| ${s.stack} | ${views.map((v) => `${ms(step(ok, v, (x) => x.ms))} (${mb(step(ok, v, (x) => x.bytes))})`).join(" | ")} |\n`;
}
out += `\nHits: from the ids or counts arriving to the first complete frame with the hits styled. The KG time (all calls of the search) is apart.\n\n| stack | ${hits.map((h) => h.replace("hits: ", "")).join(" | ")} |\n| --- |${hits.map(() => " ---: |").join("")}\n`;
for (const s of r.stacks) {
  const ok = s.runs.filter((x) => !x.failed);
  out += `| ${s.stack} | ${hits.map((h) => { const reg = ok.map((x) => x.steps.find((y) => y.id === h)).find(Boolean); return `${ms(step(ok, h, (x) => x.ms))}, ${reg ? `${reg.regime} ${reg.inView?.toLocaleString("en-AU")}` : ""}, KG ${ms(step(ok, h, (x) => x.kgMs))}`; }).join(" | ")} |\n`;
}
const errs = r.stacks.flatMap((s) => s.runs.flatMap((x) => [...(x.failed ? [x.failed] : []), ...(x.errors ?? [])].map((e) => `${s.stack}: ${e}`)));
if (errs.length) out += `\nErrors seen: ${[...new Set(errs)].slice(0, 12).map((e) => `\`${e.slice(0, 140).replace(/`/g, "'")}\``).join("; ")}.\n`;

if (input) {
  process.stdout.write(out);
  process.exit(0);
}
const text = fs.readFileSync(readme, "utf8");
const a = "<!-- generated:measure -->", b = "<!-- /generated -->";
const next = text.includes(a) ? text.slice(0, text.indexOf(a) + a.length) + "\n" + out + text.slice(text.indexOf(b)) : text + `\n${a}\n${out}${b}\n`;
if (process.argv.includes("--check")) process.exit(next === text ? 0 : 1);
fs.writeFileSync(readme, next);
console.log("README.md tables written");
