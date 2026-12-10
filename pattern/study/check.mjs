// Checks of package dr-polygon-mesh-block-weights, on the study areas in pattern/study/test that
// study.sh has weighted into <dir>/<name>/ (default $PATTERN_DATA/study):
//
// 1. For every area, the persons estimate from area-counts lies between its low and high bounds.
// 2. For an area that is the union of an SA2's Mesh Blocks (test/sa2-<code>.geojson), the estimate
//    equals the sum of G01 persons over that SA2's Ed3 SA1s within 0.5%, and the ABS SA2 cell within
//    6 × √(SA1s) persons, the perturbation tolerance of pattern/kg/area-check.mjs.
//
//   node check.mjs [dir]
//
// Runs the queries through sqlib (SQLIB_URL, default http://127.0.0.1:3035). Writes
// measurements/check.json.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, queryId } from '../kg/bootstrap.mjs';

const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');
const here = import.meta.dirname;
const dir = process.argv[2] ?? join(process.env.PATTERN_DATA ?? join(process.env.HOME, 'pattern-data'), 'study');
const STUDY = 'https://example.org/asgs/study/def#';
const PERSONS = 'https://example.org/asgs/stat/dataset/census2021-persons';

const iri = value => ({ type: 'uri', value });
const dec = value => ({ type: 'literal', value: String(value), datatype: 'http://www.w3.org/2001/XMLSchema#decimal' });
const table = (vars, rows) => ({ head: { vars }, results: { bindings: rows.map(r => Object.fromEntries(vars.map((v, i) => [v, r[i]]).filter(([, t]) => t))) } });

async function run(name, args) {
  const t0 = performance.now();
  const res = await fetch(`${api}/execute`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/sparql-results+json' },
    body: JSON.stringify({ targetId: queryId(name), backendId: BACKEND, arguments: args }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} → ${res.status}: ${text.slice(0, 400)}`);
  const rows = JSON.parse(text).results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, t]) => [k, t.value])));
  return { rows, ms: Math.round(performance.now() - t0) };
}

/** The study:RegionShare rows of an area.nt, as { sa1, share, shareLow, shareHigh }. */
function shares(file) {
  const rows = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^<([^>]+)> <([^>]+)> (?:<([^>]+)>|"([^"]*)"\S*) \.$/);
    if (!m || !m[2].startsWith(STUDY)) continue;
    const row = rows.get(m[1]) ?? {};
    row[m[2].slice(STUDY.length)] = m[3] ?? m[4];
    rows.set(m[1], row);
  }
  return [...rows.values()].filter(r => r.region);
}

const report = { at: new Date().toISOString(), areas: [] };
let failed = 0;
for (const file of readdirSync(join(here, 'test')).filter(f => f.endsWith('.geojson')).sort()) {
  const name = file.slice(0, -'.geojson'.length);
  const rows = shares(join(dir, name, 'area.nt'));
  const job = JSON.parse(readFileSync(join(dir, name, 'report.json'), 'utf8'));
  const area = table(['sa1', 'share', 'shareLow', 'shareHigh'],
    rows.map(r => [iri(r.region), dec(r.share), dec(r.shareLow), dec(r.shareHigh)]));
  const counts = await run('area-counts', [area, table(['dataset'], [[iri(PERSONS)]])]);
  const p = counts.rows[0];
  const [est, low, high] = [Number(p.estimate), Number(p.low), Number(p.high)];
  const out = { area: name, sa1s: rows.length, persons: { estimate: Math.round(est), low, high },
    withinBounds: low <= est && est <= high, jobMs: job.durationMs, queryMs: counts.ms };
  if (!out.withinBounds) failed++;

  const sa2 = name.match(/^sa2-(\d{9})$/)?.[1];
  if (sa2) {
    const sa2Iri = `https://example.org/asgs/ed3/sa2/${sa2}`;
    const own = (await run('ed3-sa2-sa1s', [table(['sa2'], [[iri(sa2Iri)]])])).rows.map(r => r.sa1);
    const whole = table(['sa1', 'share', 'shareLow', 'shareHigh'], own.map(s => [iri(s), dec(1)]));
    const sa1Sum = Number((await run('area-counts', [whole, table(['dataset'], [[iri(PERSONS)]])])).rows[0].estimate);
    const cell = Number((await run('region-statistics', [table(['region'], [[iri(sa2Iri)]])])).rows
      .find(r => r.dataset === PERSONS && r.source === sa2Iri).value);
    const limit = 6 * Math.sqrt(own.length);
    out.sa2 = { code: sa2, sa1s: own.length, sa1Sum, cell, limit: Math.round(limit * 10) / 10,
      vsSa1Sum: Math.round((est / sa1Sum - 1) * 1e4) / 1e4, vsCell: Math.round(est - cell) };
    if (Math.abs(est / sa1Sum - 1) > 0.005 || Math.abs(est - cell) > limit) failed++;
  }
  report.areas.push(out);
  console.log(`${name}: ${out.sa1s} SA1s, persons ${out.persons.estimate} in [${low}, ${high}]${out.withinBounds ? '' : ' OUTSIDE'}`
    + (out.sa2 ? `; SA2 SA1 sum ${out.sa2.sa1Sum} (${(out.sa2.vsSa1Sum * 100).toFixed(2)}%), cell ${out.sa2.cell}` : '')
    + `; job ${out.jobMs} ms, query ${out.queryMs} ms`);
}
report.failed = failed;
mkdirSync(join(here, 'measurements'), { recursive: true });
writeFileSync(join(here, 'measurements', 'check.json'), JSON.stringify(report, null, 2) + '\n');
console.log(failed ? `${failed} failures` : 'all checks pass');
process.exit(failed ? 1 : 0);
