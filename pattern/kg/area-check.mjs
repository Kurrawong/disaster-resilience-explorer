// Checks of package dr-vulnerability-queries, for whole Ed3 SA2s given as their SA1s with share 1.
//
// 1. Exact: each area-counts estimate equals the sum of the SA1 observations read one SA1 at a
//    time with region-statistics. This checks the query's arithmetic.
// 2. Against the ABS: each estimate is compared with the value the ABS publishes for the SA2. The
//    ABS perturbs every Census cell on its own, at every level, so a sum of n SA1 cells and the
//    SA2 cell differ. The tolerance is 6 × √n persons. It was set from the first run of these
//    SA2s (largest difference 5.7 × √n), because the ABS does not publish the perturbation size.
// 3. area-seifa-deciles puts the whole SA2 in one IRSD decile, with the SA1 persons sum.
// 4. area-health-conditions (Census 2021 G19) passes checks 1 and 2 as well, where the KG has G19.
//
//   node area-check.mjs [sa2 code ...]
//
// Runs every query through sqlib (SQLIB_URL, default http://127.0.0.1:3035). Writes
// measurements/area-check.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, queryId } from './bootstrap.mjs';

const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');
const ED3 = 'https://example.org/asgs/ed3';
// Two SA2s with over 3,000 persons in each state and territory, from the north and the south.
const DEFAULT = ['101021007', '119021659', '209041224', '213051589', '305011105', '309071552',
  '318021474', '401011001', '403031067', '509011232', '601031016', '602011052', '701031032',
  '801011001', '801061131'];
const PER_ROOT_N = 6;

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

const key = r => [r.dataset, r.item ?? '', r.measure].join(' ');
const short = k => k.replace(/https:\/\/example\.org\/asgs\/(stat\/)?/g, '');
const report = { at: new Date().toISOString(), perRootN: PER_ROOT_N, sa2s: [] };
let failed = 0;

for (const code of process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT) {
  const sa2 = `${ED3}/sa2/${code}`;
  const sa1s = (await run('ed3-sa2-sa1s', [table(['sa2'], [[iri(sa2)]])])).rows.map(r => r.sa1);
  if (!sa1s.length) throw new Error(`${code}: no Ed3 SA1s`);
  const area = table(['sa1', 'share', 'shareLow', 'shareHigh'], sa1s.map(s => [iri(s), dec(1)]));
  const counts = await run('area-counts', [area]);
  const bands = await run('area-age-bands', [area]);
  const seifa = await run('area-seifa-deciles', [area, table(['index'], [[iri('https://example.org/asgs/class/seifa/IRSD')]])]);
  const health = await run('area-health-conditions', [area]);
  const all = [...counts.rows, ...health.rows];

  // 1. The same sums, one SA1 at a time, through region-statistics. Only count measures: the
  // query returns every kind, and the counts are the ones area-counts returns.
  const counted = new Set(all.map(key));
  const sums = new Map();
  for (const s of sa1s) {
    for (const r of (await run('region-statistics', [table(['region'], [[iri(s)]])])).rows) {
      if (r.source === s && counted.has(key(r))) sums.set(key(r), (sums.get(key(r)) ?? 0) + Number(r.value));
    }
  }
  const exact = all.filter(r => Math.abs(Number(r.estimate) - (sums.get(key(r)) ?? NaN)) > 1e-9 || isNaN(sums.get(key(r))));
  failed += exact.length;

  // 2. Against the SA2 cells.
  const published = new Map((await run('region-statistics', [table(['region'], [[iri(sa2)]])])).rows
    .filter(r => r.source === sa2).map(r => [key(r), Number(r.value)]));
  const limit = PER_ROOT_N * Math.sqrt(sa1s.length);
  const diffs = all.filter(r => published.has(key(r)))
    .map(r => ({ key: short(key(r)), total: r.total === 'true', got: Number(r.estimate), want: published.get(key(r)) }))
    .map(d => ({ ...d, abs: Math.abs(d.got - d.want) }));
  const outside = diffs.filter(d => d.abs > limit);
  failed += outside.length;

  // 3. SEIFA.
  const persons = counts.rows.find(r => r.dataset.endsWith('/census2021-persons'));
  const seifaPersons = seifa.rows.reduce((s, r) => s + Number(r.estimate), 0);
  const seifaOk = seifa.rows.length === 1 && seifaPersons === Number(persons.estimate);
  if (!seifaOk) failed++;

  const out = {
    sa2: code, sa1s: sa1s.length, rows: all.length, healthRows: health.rows.length,
    exactMismatches: exact.map(r => short(key(r))),
    compared: diffs.length, limit: Math.round(limit * 10) / 10, maxAbs: Math.max(0, ...diffs.map(d => d.abs)),
    outside: outside.map(d => d.key), worst: diffs.sort((a, b) => b.abs - a.abs).slice(0, 3),
    persons: { sa1Sum: Number(persons.estimate), published: published.get(key(persons)) },
    bands: Object.fromEntries(bands.rows.map(r => [r.band, Number(r.estimate)])),
    seifaIrsd: { deciles: seifa.rows.map(r => Number(r.decile)), persons: seifaPersons, ok: seifaOk },
    ms: { counts: counts.ms, bands: bands.ms, seifa: seifa.ms, health: health.ms },
  };
  report.sa2s.push(out);
  console.log(`${code}: ${out.sa1s} SA1s; exact ${out.rows - exact.length}/${out.rows}; ABS ${out.compared - outside.length}/${out.compared} within ${out.limit} (max ${out.maxAbs}); persons ${out.persons.sa1Sum} vs ${out.persons.published}; IRSD decile ${out.seifaIrsd.deciles}; G19 rows ${out.healthRows}; ${out.ms.counts} ms`);
}
report.failed = failed;
writeFileSync(join(import.meta.dirname, 'measurements', 'area-check.json'), JSON.stringify(report, null, 2) + '\n');
console.log(failed ? `${failed} failures` : 'all checks pass');
process.exit(failed ? 1 : 0);
