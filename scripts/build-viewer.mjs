// Build out/viewer.html from the sqlib SELECT results (dec-viewer-static-html).
// Usage: node scripts/build-viewer.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const rows = path => read(path).results.bindings;
const val = (b, k) => (b[k] ? b[k].value : null);

const BASE = 'https://example.org/asgs/ed4/';
const DEF = 'https://example.org/asgs/def#';
const LEVELS = [
  ['aus', 'Australia', 'AUS', 'Australia'],
  ['ste', 'State', 'STE', 'State or Territory'],
  ['gccsa', 'GreaterCapitalCityStatisticalArea', 'GCCSA', 'Greater Capital City Statistical Area'],
  ['sa4', 'StatisticalArea4', 'SA4', 'Statistical Area Level 4'],
  ['sa3', 'StatisticalArea3', 'SA3', 'Statistical Area Level 3'],
  ['sa2', 'StatisticalArea2', 'SA2', 'Statistical Area Level 2'],
  ['sa1', 'StatisticalArea1', 'SA1', 'Statistical Area Level 1'],
];
const levelOfClass = Object.fromEntries(LEVELS.map(([, cls], i) => [DEF + cls, i]));

// Regions, ordered by level then code, so a parent index is always known.
const regions = rows('out/viewer-regions.json')
  .map(b => ({
    level: levelOfClass[val(b, 'class')],
    iri: val(b, 'region'),
    code: val(b, 'code'),
    name: val(b, 'name'),
    parent: val(b, 'parent'),
    area: val(b, 'area'),
    flag: val(b, 'changeFlag'),
    change: val(b, 'changeLabel'),
  }))
  .sort((a, b) => a.level - b.level || a.code.localeCompare(b.code));

const index = new Map(regions.map((r, i) => [r.iri, i]));
const changeLabels = [...new Set(regions.map(r => r.change))];
for (const r of regions) {
  const expected = `${BASE}${LEVELS[r.level][0]}/${r.code}`;
  if (r.iri !== expected) throw new Error(`unexpected IRI ${r.iri}`);
}
const R = regions.map(r => [
  r.level, r.code, r.name === r.code ? 0 : r.name,
  r.parent ? index.get(r.parent) : -1,
  r.area === null ? 0 : Number(r.area), Number(r.flag), changeLabels.indexOf(r.change),
]);

// Provenance: every subject of the prov graph with its properties.
const prov = {};
for (const b of rows('out/viewer-prov.json')) {
  const s = val(b, 's');
  const o = b.o.type === 'uri' ? { u: b.o.value } : { l: b.o.value, d: b.o.datatype };
  ((prov[s] ??= {})[val(b, 'p')] ??= []).push(o);
}

const checks = {
  counts: rows('out/check-counts.json').map(b => [val(b, 'class').replace(DEF, ''), Number(val(b, 'regions'))]),
  parents: rows('out/check-parents.json').map(b => [val(b, 'region'), val(b, 'problem')]),
  predicates: rows('out/check-predicates.json').map(b => [val(b, 'p'), Number(val(b, 'triples'))]),
  prov: rows('out/check-prov.json').map(b => [val(b, 'job'), Number(val(b, 'rows')), Number(val(b, 'decisions'))]),
  sourceRows: read('out/source-rows.json'),
};

const data = {
  builtAt: new Date().toISOString(),
  base: BASE,
  levels: LEVELS.map(([key, cls, abbr, label]) => ({ key, cls, abbr, label })),
  changeLabels,
  R,
  prov,
  pm: read('decisions.json'),
  sources: read('data/sources.json'),
  reports: Object.fromEntries(['aus', 'ste', 'gccsa', 'sa4', 'sa3', 'sa2', 'sa1', 'prov']
    .map(job => [job, read(`reports/${job}.json`)])),
  checks,
};

const json = JSON.stringify(data).replace(/</g, '\\u003c');
// The wrybill canvas script (web/, mode canvas) and the SKOS Turtle it draws.
const canvasJs = readFileSync('web/dist-canvas/asgs-canvas.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const skos = JSON.stringify(readFileSync('out/asgs-ed4-skos.ttl', 'utf8')).replace(/</g, '\\u003c');
const html = readFileSync('viewer/template.html', 'utf8')
  .replace('/*CANVAS*/', () => canvasJs)
  .replace('/*SKOS*/null', () => skos)
  .replace('/*DATA*/null', () => json);
writeFileSync('out/viewer.html', html);
console.error(`out/viewer.html: ${(html.length / 1e6).toFixed(1)} MB, ${R.length} regions`);
