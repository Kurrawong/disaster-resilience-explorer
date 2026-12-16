// Measure the KG plane through sqlib (the front door, gzip) and check it.
//
//   node measure.mjs collect   # runs every measurement, writes measurements/results.json
//   node measure.mjs render    # writes the generated section of README.md from results.json
//   node measure.mjs check     # exit 1 if README.md is not what render would write
//
// collect needs the compose stack up (compose.yaml) and the tools published
// (bootstrap.mjs, then a sqlib restart). It reads measurements/load.json,
// written by load.sh. Environment: FRONT (default http://127.0.0.1:3080),
// FUSEKI (default http://127.0.0.1:3330/pattern/sparql), REPS (default 5).
import http from 'node:http';
import zlib from 'node:zlib';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const here = import.meta.dirname ?? dirname(new URL(import.meta.url).pathname);
const FRONT = process.env.FRONT ?? 'http://127.0.0.1:3080';
const FUSEKI = process.env.FUSEKI ?? 'http://127.0.0.1:3330/pattern/sparql';
const TOOLS = `${FRONT}/tools/asgs-pattern`;
const REPS = Number(process.env.REPS ?? 5);
const RESULTS = join(here, 'measurements/results.json');
const README = join(here, 'README.md');
const B = 'https://example.org/asgs/ed4/';
const F = 'urn:jena:lucene:field#';
/** The area range bounds of pattern-facets (queries/pattern-facets.rq). */
const AREA_BOUNDS = [0.01, 0.1, 1, 10, 100, 1000, 10000];

// ------------------------------------------------------------------ HTTP --

/** GET with gzip; returns status, ms, wire bytes, the decoded body and Server-Timing. */
function get(url, accept) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const req = http.get(url, { headers: { 'accept-encoding': 'gzip', ...(accept ? { accept } : {}) } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        const wire = Buffer.concat(chunks);
        const body = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(wire) : wire;
        resolve({ status: res.statusCode, ms, wireBytes: wire.length, rawBytes: body.length,
          encoding: res.headers['content-encoding'] ?? 'identity',
          serverTiming: res.headers['server-timing'] ?? null, body: body.toString('utf8'), url });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/** POST a SPARQL query to Fuseki, JSON results. */
async function sparql(query) {
  const res = await fetch(FUSEKI, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Fuseki ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).results.bindings;
}

const qs = params => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();
/** The filter parameters of the measured cases as CQL2-JSON, as the Area Brief builds it. */
function cqlOf(p, extra = []) {
  const c = [];
  const list = (field, s) => { const v = String(s).split(',').map(x => x.trim()); c.push(v.length === 1 ? { op: '=', args: [{ property: F + field }, v[0]] } : { op: 'in', args: [{ property: F + field }, v] }); };
  if (p.layer) list('layer', p.layer);
  if (p.entityType) list('entityType', p.entityType);
  if (p.changeLabel) list('changeLabel', p.changeLabel);
  if (p.ancestor) list('ancestor', p.ancestor);
  if (p.cellPrefix) {
    const cp = String(p.cellPrefix);
    c.push(cp.length >= 6 && cp.length <= 9 ? { op: '=', args: [{ property: F + `cell${cp.length - 1}` }, cp] } : { op: 'like', args: [{ property: F + 'cell' }, `${cp}%`] });
  }
  if (p.areaMin != null) c.push({ op: '>=', args: [{ property: F + 'area' }, Number(p.areaMin)] });
  if (p.areaMax != null) c.push({ op: '<', args: [{ property: F + 'area' }, Number(p.areaMax)] });
  if (p.bbox) c.push({ op: 's_intersects', args: [{ property: F + 'location' }, { bbox: String(p.bbox).split(',').map(Number) }] });
  c.push(...extra);
  return c.length ? JSON.stringify(c.length === 1 ? c[0] : { op: 'and', args: c }) : undefined;
}
const FEATURE_FIELDS = JSON.stringify([F + 'label', F + 'labelPrefix', F + 'codePrefix']);
const anc = l => F + 'anc' + l[0].toUpperCase() + l.slice(1);
/** The measured cases name the tools they were written for; each maps onto the value-only tools. */
function mapped(name, p) {
  const base = { fields: FEATURE_FIELDS, query: p.q ?? '*', filter: cqlOf(p) };
  switch (name) {
    case 'pattern-search': return ['features-query', { ...base, limit: p.pageSize ?? 50, after: p.after ?? '*' }, null];
    case 'pattern-facets': return ['facet', { ...base, index: 'reference', facets: JSON.stringify([F + 'layer', F + 'entityType', F + 'changeLabel', anc(p.ancestorLevel ?? 'sa4'),
      { field: F + 'area', ranges: [null, 0.01, 0.1, 1, 10, 100, 1000, 10000, null] }]) }, null];
    case 'pattern-cell-counts': return ['features-facet-drilldown', { ...base, facets: JSON.stringify([F + `cell${p.res ?? 6}`]) }, 'cell'];
    case 'pattern-area-counts': return ['features-facet-drilldown', { ...base, facets: JSON.stringify([anc(p.level ?? 'sa2')]) }, 'area'];
    case 'pattern-viewport-fids': return ['features-fids', { ...base, filter: cqlOf({ ...p, layer: p.vlayer }), limit: p.budget ?? 200000 }, null];
    case 'pattern-feature': return ['pattern-feature', { filter: cqlOf({ layer: p.flayer }, [{ op: '=', args: [{ property: F + 'fid' }, Number(p.ffid)] }]) }, null];
    default: return [name, p, null];
  }
}
const tool = async (name, params, f = 'json') => {
  const [n, p, valueAs] = mapped(name, params);
  const r = await get(`${TOOLS}/${n}?${qs({ ...p, f })}`);
  if (valueAs && r.status === 200) r.body = r.body.replaceAll('"value":{', `"${valueAs}":{`).replace('"vars":["field","value"', `"vars":["field","${valueAs}"`);
  return r;
};
const rows = r => {
  if (r.status !== 200) throw new Error(`${r.url} → ${r.status}: ${r.body.slice(0, 300)}`);
  return JSON.parse(r.body).results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
};

// ------------------------------------------------------------ statistics --

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : null;
};
const summary = xs => ({ n: xs.length, p50: round(pct(xs, 50)), p95: round(pct(xs, 95)), max: round(Math.max(...xs)) });
const round = x => (x == null ? null : Math.round(x * 10) / 10);

// --------------------------------------------------------------- filters --

/** The fixed filter set. `structural` filters have a TDB2-only reference. */
function filters(finest) {
  const anc = (lvl, code) => `${B}${lvl}/${code}`;
  return [
    { id: 'all', p: {} },
    { id: 'text-braid', p: { q: 'braid*' } },
    { id: 'text-wagga', p: { q: 'wagga*' } },
    { id: 'text-north', p: { q: 'north*' } },
    { id: 'text-sydney', p: { q: 'sydney*' } },
    { id: 'text-mel', p: { q: 'mel*' } },
    { id: 'text-phrase', p: { q: '"st kilda"' } },
    { id: 'text-two-words', p: { q: 'port mac*' } },
    { id: 'text-code-prefix', p: { q: '1*' } },
    { id: 'text-code-10102', p: { q: '10102*' } },
    { id: 'text-and-layer', p: { q: 'north*', layer: 'sa2' } },
    { id: 'text-and-state', p: { q: 'east*', ancestor: anc('ste', '2') } },
    { id: 'layer-sa2', p: { layer: 'sa2' }, structural: true },
    { id: 'layer-sa3-sa4', p: { layer: 'sa3,sa4' }, structural: true },
    { id: `layer-${finest}`, p: { layer: finest }, structural: true },
    { id: 'anc-nsw', p: { ancestor: anc('ste', '1') }, structural: true },
    { id: 'anc-gsyd', p: { ancestor: anc('gccsa', '1GSYD') }, structural: true },
    { id: 'anc-sa4-101', p: { ancestor: anc('sa4', '101') }, structural: true },
    { id: 'anc-sa3-10102', p: { ancestor: anc('sa3', '10102') }, structural: true },
    { id: 'anc-two-states', p: { ancestor: `${anc('ste', '3')},${anc('ste', '5')}` }, structural: true },
    { id: 'change-new', p: { changeLabel: 'New' }, structural: true },
    { id: 'area-small', p: { areaMax: 1 }, structural: true },
    { id: 'area-large', p: { areaMin: 10000 }, structural: true },
    { id: 'area-mid-sa2', p: { areaMin: 10, areaMax: 100, layer: 'sa2' }, structural: true },
    { id: 'type-sa2', p: { entityType: 'https://example.org/asgs/def#StatisticalArea2' }, structural: true },
    { id: 'bbox-aus', p: { bbox: '112,-44,154,-10' } },
    { id: 'bbox-sydney', p: { bbox: '150.6,-34.2,151.4,-33.5' } },
    { id: 'bbox-melbourne', p: { bbox: '144.6,-38.1,145.3,-37.6' } },
    { id: 'bbox-brisbane-sa1', p: { bbox: '152.8,-27.7,153.3,-27.2', layer: 'sa1' } },
    { id: 'bbox-canberra-small', p: { bbox: '149.10,-35.32,149.16,-35.26' } },
    { id: 'bbox-outback', p: { bbox: '130,-27,135,-22' } },
    { id: 'bbox-text', p: { bbox: '150,-35,152,-33', q: 'north*' } },
    { id: 'bbox-layer-anc', p: { bbox: '150,-35,152,-33', layer: 'sa2', ancestor: anc('gccsa', '1GSYD') } },
    { id: 'cell-prefix', p: { cellPrefix: 'R8606' } },
    { id: 'combo-all', p: { q: 'north*', layer: 'sa2,sa3', changeLabel: 'No change', areaMin: 1, bbox: '140,-40,155,-25' } },
  ];
}

// ----------------------------------------------------------- reference --

/** SPARQL over TDB2 only (no Lucene) selecting the features of a structural filter. */
function tdbPattern(p) {
  const parts = ['?e <https://example.org/pattern#layer> ?layer .'];
  const list = s => s.split(',').map(x => x.trim()).filter(Boolean);
  if (p.layer) parts.push(`FILTER (?layer IN (${list(p.layer).map(x => JSON.stringify(x)).join(',')}))`);
  if (p.ancestor) parts.push(`VALUES ?anc { ${list(p.ancestor).map(x => `<${x}>`).join(' ')} } ?e <http://www.w3.org/2004/02/skos/core#broaderTransitive> ?anc .`);
  if (p.changeLabel) parts.push(`?e <https://example.org/asgs/def#changeLabel> ?cl . FILTER (?cl IN (${list(p.changeLabel).map(x => JSON.stringify(x)).join(',')}))`);
  if (p.entityType) parts.push(`VALUES ?et { ${list(p.entityType).map(x => `<${x}>`).join(' ')} } ?e a ?et .`);
  if (p.areaMin != null || p.areaMax != null) {
    parts.push('?e <https://example.org/asgs/def#areaAlbersSqKm> ?ar .');
    if (p.areaMin != null) parts.push(`FILTER (?ar >= ${p.areaMin})`);
    if (p.areaMax != null) parts.push(`FILTER (?ar < ${p.areaMax})`);
  }
  // Features with a fid are the indexed ones (geo:Feature with pattern triples).
  parts.push('?e a <http://www.opengis.net/ont/geosparql#Feature> .');
  return parts.join('\n  ');
}

/** The same filter as a luc:query hit set, for filters with text or bbox. */
function lucPattern(p) {
  const clauses = [];
  const inList = (field, s) => clauses.push({ op: 'in', args: [{ property: F + field }, s.split(',').map(x => x.trim())] });
  if (p.layer) inList('layer', p.layer);
  if (p.entityType) inList('entityType', p.entityType);
  if (p.changeLabel) inList('changeLabel', p.changeLabel);
  if (p.ancestor) inList('ancestor', p.ancestor);
  if (p.cellPrefix) clauses.push({ op: 'like', args: [{ property: F + 'cell' }, `${p.cellPrefix}%`] });
  if (p.areaMin != null) clauses.push({ op: '>=', args: [{ property: F + 'area' }, Number(p.areaMin)] });
  if (p.areaMax != null) clauses.push({ op: '<', args: [{ property: F + 'area' }, Number(p.areaMax)] });
  if (p.bbox) clauses.push({ op: 's_intersects', args: [{ property: F + 'location' }, { bbox: p.bbox.split(',').map(Number) }] });
  const cql = clauses.length ? JSON.stringify({ op: 'and', args: clauses }) : '';
  const fields = JSON.stringify([F + 'label', F + 'labelPrefix', F + 'codePrefix']);
  const lit = s => JSON.stringify(s);
  return `(?h ?e) <urn:jena:lucene:index#query> ("reference" ${lit(fields)} ${lit(p.q ?? '*')} ${lit(cql)} "" -1 0) .`;
}

/** Reference counts per key for one filter: GROUP BY over TDB2. */
async function reference(f, finestLevel) {
  const where = f.structural ? tdbPattern(f.p) : lucPattern(f.p);
  const group = async (bind, extra = '') => {
    const b = await sparql(`SELECT ?k (COUNT(DISTINCT ?e) AS ?n) WHERE {\n  ${where}\n  ${bind}\n  ${extra}\n} GROUP BY ?k`);
    return Object.fromEntries(b.map(x => [x.k.value, Number(x.n.value)]));
  };
  const total = (await sparql(`SELECT (COUNT(DISTINCT ?e) AS ?n) WHERE {\n  ${where}\n}`))[0].n.value;
  return {
    set: f.structural ? 'TDB2 only' : 'luc:query hit set, grouped in TDB2',
    total: Number(total),
    layer: await group('?e <https://example.org/pattern#layer> ?k .'),
    changeLabel: await group('?e <https://example.org/asgs/def#changeLabel> ?k .'),
    ancSa4: await group('?e <http://www.w3.org/2004/02/skos/core#broaderTransitive> ?k . FILTER (CONTAINS(STR(?k), "/sa4/"))'),
    ancSa2: await group('?e <http://www.w3.org/2004/02/skos/core#broaderTransitive> ?k . FILTER (CONTAINS(STR(?k), "/sa2/"))'),
    cell6: await group('?e <https://example.org/pattern#cell6> ?k .'),
    cell8: await group('?e <https://example.org/pattern#cell8> ?k .'),
    // Area buckets as pattern-facets defines them: [low, high) in km2, low of the first bucket open.
    area: await group(`?e <https://example.org/asgs/def#areaAlbersSqKm> ?ar .
      BIND (${AREA_BOUNDS.reduceRight((acc, b, i) => `IF(?ar < ${b}, "${i === 0 ? '' : AREA_BOUNDS[i - 1]}-${b}", ${acc})`, `"${AREA_BOUNDS.at(-1)}-"`)} AS ?k)`),
  };
}

const diff = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = [];
  for (const k of keys) if ((a[k] ?? 0) !== (b[k] ?? 0)) out.push({ key: k, kg: a[k] ?? 0, reference: b[k] ?? 0 });
  return out;
};

// ------------------------------------------------------------- WKT scan --

const WKT_RE = /asWKT|wktLiteral|\b(MULTI)?(POLYGON|POINT|LINESTRING)\s*\(|GEOMETRYCOLLECTION\s*\(/i;
const scanned = { responses: 0, bytes: 0, withWkt: [] };
function scan(r, expectWkt = false) {
  if (expectWkt) return WKT_RE.test(r.body);
  scanned.responses += 1;
  scanned.bytes += r.rawBytes;
  if (WKT_RE.test(r.body)) scanned.withWkt.push(r.url);
  return false;
}

// -------------------------------------------------------------- collect --

async function collect() {
  const started = new Date().toISOString();
  const load = existsSync(join(here, 'measurements/load.json')) ? JSON.parse(readFileSync(join(here, 'measurements/load.json'), 'utf8')) : null;
  const stats = Object.fromEntries((await sparql(
    'PREFIX luc: <urn:jena:lucene:index#> SELECT ?p ?o WHERE { (?s ?p ?o) luc:stats ("reference") FILTER (?s = <file:///config.ttl#reference>) }'
  ).catch(() => [])).map(b => [b.p.value.split('#').pop(), Number(b.o.value)]));
  const layerCounts = rows(await tool('pattern-facets', {}));
  const layers = Object.fromEntries(layerCounts.filter(r => r.field === F + 'layer').map(r => [r.value, Number(r.count)]));
  const finest = layers.mb ? 'mb' : 'sa1';
  const docs = Object.values(layers).reduce((a, b) => a + b, 0);
  const fs = filters(finest);
  console.error(`features ${docs}, finest layer ${finest}, ${fs.length} filters, ${REPS} reps`);

  // Warm up every tool once per filter.
  for (const f of fs) {
    await Promise.all([tool('pattern-search', { ...f.p, pageSize: 50 }), tool('pattern-facets', f.p)]);
  }

  // S3: search + facets, in parallel as a page does.
  const s3 = { pair: [], search: [], facets: [], perFilter: {} };
  for (let rep = 0; rep < REPS; rep++) {
    for (const f of fs) {
      const t0 = performance.now();
      const [a, b] = await Promise.all([tool('pattern-search', { ...f.p, pageSize: 50 }), tool('pattern-facets', f.p)]);
      const pair = performance.now() - t0;
      rows(a); rows(b); scan(a); scan(b);
      s3.pair.push(pair); s3.search.push(a.ms); s3.facets.push(b.ms);
      (s3.perFilter[f.id] ??= []).push(round(pair));
    }
  }

  // S13: counts by cell (res 5 to 8) and by area (sa4, sa2, sa1).
  const s13 = { cell: {}, area: {}, all: [] };
  for (let rep = 0; rep < Math.max(2, Math.ceil(REPS / 2)); rep++) {
    for (const f of fs) {
      for (const res of [5, 6, 7, 8]) {
        const r = await tool('pattern-cell-counts', { ...f.p, res }); rows(r); scan(r);
        (s13.cell[res] ??= []).push(r.ms); s13.all.push(r.ms);
      }
      for (const level of ['sa4', 'sa2', 'sa1']) {
        const r = await tool('pattern-area-counts', { ...f.p, level }); rows(r); scan(r);
        (s13.area[level] ??= []).push(r.ms); s13.all.push(r.ms);
      }
    }
  }

  // S4: viewport fids at 1k, 10k and 100k hits on the finest layer, around Sydney.
  const total = async p => Number(rows(await tool('pattern-search', { ...p, pageSize: 1 }))[0]?.total ?? 0);
  const layerTotal = await total({ layer: finest });
  const s4 = { layer: finest, layerTotal, targets: [] };
  for (const target of [1000, 10000, 100000]) {
    let bbox = null, hits = 0, note = null;
    if (target >= layerTotal) {
      hits = layerTotal;
      note = `the ${finest} layer holds ${layerTotal} features, fewer than ${target}: measured on the whole layer`;
    } else {
      let lo = 0.001, hi = 40;
      for (let i = 0; i < 30; i++) {
        const w = (lo + hi) / 2;
        const box = [151.05 - w, -33.85 - w * 0.8, 151.05 + w, -33.85 + w * 0.8].map(x => x.toFixed(5)).join(',');
        hits = await total({ layer: finest, bbox: box });
        bbox = box;
        if (Math.abs(hits - target) / target < 0.03) break;
        if (hits < target) lo = w; else hi = w;
      }
    }
    const params = { vlayer: finest, ...(bbox ? { bbox } : {}) };
    await tool('pattern-viewport-fids', params, 'tsv');
    const runs = [];
    for (let rep = 0; rep < REPS; rep++) {
      const r = await tool('pattern-viewport-fids', params, 'tsv');
      if (r.status !== 200) throw new Error(`${r.url} → ${r.status}`);
      scan(r);
      const lines = r.body.trim().split('\n');
      runs.push({ ms: r.ms, wireBytes: r.wireBytes, rawBytes: r.rawBytes, rows: lines.length - 1, encoding: r.encoding, serverTiming: r.serverTiming });
    }
    s4.targets.push({ target, bbox, hits, note, ms: summary(runs.map(r => r.ms)), wireBytes: runs[0].wireBytes,
      rawBytes: runs[0].rawBytes, rows: runs[0].rows, encoding: runs[0].encoding, serverTiming: runs.map(r => r.serverTiming) });
  }

  // Feature detail, for the scan and a timing.
  const feature = [];
  for (const f of fs.slice(0, 10)) {
    // Suburbs and councils (layers sal and lga) have no fid, so pattern-feature cannot fetch them.
    const hit = rows(await tool('pattern-search', { ...f.p, pageSize: 5 })).find(h => h.fid);
    if (!hit) continue;
    const r = await tool('pattern-feature', { flayer: hit.layer_, ffid: hit.fid }); rows(r); scan(r);
    feature.push(r.ms);
  }

  // R2, partly: the spatial and text matches against references that do not use Lucene.
  const matches = [];
  const spatial = [
    { anc: `${B}ste/8`, bbox: '149.10,-35.32,149.16,-35.26' },
    { anc: `${B}sa3/10102`, bbox: '149.2,-35.6,149.8,-35.2' },
    { anc: `${B}sa4/101`, bbox: '149.5,-36.5,150.0,-36.0' },
    { anc: `${B}gccsa/8ACTE`, bbox: '149.0,-35.5,149.05,-35.4' },
  ];
  for (const t of spatial) {
    const [x0, y0, x1, y1] = t.bbox.split(',');
    const poly = `<http://www.opengis.net/def/crs/EPSG/0/7844> POLYGON((${y0} ${x0}, ${y0} ${x1}, ${y1} ${x1}, ${y1} ${x0}, ${y0} ${x0}))`;
    const ref = await sparql(`PREFIX geo: <http://www.opengis.net/ont/geosparql#> PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
      SELECT (COUNT(DISTINCT ?e) AS ?n) WHERE { ?e <http://www.w3.org/2004/02/skos/core#broaderTransitive> <${t.anc}> ;
        geo:hasDefaultGeometry/geo:asWKT ?w . FILTER (geof:sfIntersects(?w, ${JSON.stringify(poly)}^^geo:wktLiteral)) }`);
    const kg = await total({ ancestor: t.anc, bbox: t.bbox });
    matches.push({ kind: 'bbox', params: { ancestor: t.anc, bbox: t.bbox }, kg, reference: Number(ref[0].n.value),
      referenceBy: 'geof:sfIntersects over TDB2 (Jena GeoSPARQL), same ancestor' });
  }
  for (const prefix of ['braid', 'wagga', 'north', 'mel', 'port']) {
    const ref = await sparql(`SELECT (COUNT(DISTINCT ?e) AS ?n) WHERE { ?e <https://example.org/pattern#fid> ?fid ; <http://www.w3.org/2000/01/rdf-schema#label> ?l ;
      <http://purl.org/dc/terms/identifier> ?c . FILTER (REGEX(?l, "(^|[^A-Za-z0-9])${prefix}", "i") || STRSTARTS(LCASE(?c), "${prefix}")) }`);
    const kg = await total({ q: `${prefix}*` });
    matches.push({ kind: 'text', params: { q: `${prefix}*` }, kg, reference: Number(ref[0].n.value),
      referenceBy: 'REGEX on a word start of rdfs:label, or code prefix, over TDB2' });
  }

  // R3, R11: counts equal a GROUP BY over TDB2.
  const checks = [];
  const chosen = fs.filter(f => ['all', 'layer-sa2', 'anc-nsw', 'anc-sa4-101', 'change-new', 'area-mid-sa2',
    'anc-two-states', 'text-north', 'bbox-sydney', 'bbox-text'].includes(f.id));
  for (const f of chosen) {
    const ref = await reference(f);
    const facetRows = rows(await tool('pattern-facets', { ...f.p, ancestorLevel: 'sa4' }));
    const byField = field => Object.fromEntries(facetRows.filter(r => r.field === F + field).map(r => [r.value, Number(r.count)]));
    const cells = async res => Object.fromEntries(rows(await tool('pattern-cell-counts', { ...f.p, res })).map(r => [r.cell, Number(r.count)]));
    const areas = async level => Object.fromEntries(rows(await tool('pattern-area-counts', { ...f.p, level })).map(r => [r.area, Number(r.count)]));
    const searchTotal = await total(f.p);
    const selected = new Set(Object.keys(f.p));
    const c = { filter: f.id, params: f.p, set: ref.set, totalKg: searchTotal, totalReference: ref.total, comparisons: {} };
    // A field the filter selects on is counted sideways, so it is not the set's GROUP BY.
    if (!selected.has('layer')) c.comparisons['facet layer'] = diff(byField('layer'), ref.layer);
    if (!selected.has('changeLabel')) c.comparisons['facet changeLabel'] = diff(byField('changeLabel'), ref.changeLabel);
    c.comparisons['facet ancestor sa4'] = diff(byField('ancSa4'), ref.ancSa4);
    c.comparisons['area counts sa4'] = diff(await areas('sa4'), ref.ancSa4);
    c.comparisons['area counts sa2'] = diff(await areas('sa2'), ref.ancSa2);
    c.comparisons['cell counts res 6'] = diff(await cells(6), ref.cell6);
    c.comparisons['cell counts res 8'] = diff(await cells(8), ref.cell8);
    if (f.p.areaMin == null && f.p.areaMax == null) {
      // R12: the area histogram. A range row's low is empty for the open first bucket.
      const hist = Object.fromEntries(facetRows.filter(r => r.field === F + 'area')
        .map(r => [`${r.low ? Number(r.low) : ''}-${r.high ? Number(r.high) : ''}`, Number(r.count)]).filter(([, n]) => n > 0));
      c.comparisons['area histogram'] = diff(hist, ref.area);
    }
    c.keysCompared = Object.fromEntries(Object.entries({ layer: ref.layer, changeLabel: ref.changeLabel, ancSa4: ref.ancSa4,
      ancSa2: ref.ancSa2, cell6: ref.cell6, cell8: ref.cell8, areaBuckets: ref.area }).map(([k, v]) => [k, Object.keys(v).length]));
    c.ok = searchTotal === ref.total && Object.values(c.comparisons).every(d => d.length === 0);
    checks.push(c);
  }

  // S9 positive control: the export must show WKT, so the scanner can see it.
  const exp = await get(`${TOOLS}/pattern-export-rdf?${qs({ iris: `${B}sa2/101021007` })}`);
  const control = { url: exp.url, status: exp.status, wktFound: scan(exp, true) };

  const result = {
    started, finished: new Date().toISOString(), front: FRONT, reps: REPS,
    scale: { features: docs, layers, note: 'The design targets 15 million features; this index holds the count above.' },
    load, luceneStats: stats,
    s3: { pair: summary(s3.pair), search: summary(s3.search), facets: summary(s3.facets), filters: fs.length, perFilter: s3.perFilter },
    s13: { all: summary(s13.all), cell: Object.fromEntries(Object.entries(s13.cell).map(([k, v]) => [k, summary(v)])),
      area: Object.fromEntries(Object.entries(s13.area).map(([k, v]) => [k, summary(v)])) },
    s4, feature: summary(feature),
    correctness: checks, matches,
    s9: { responses: scanned.responses, bytes: scanned.bytes, withWkt: scanned.withWkt, control },
  };
  writeFileSync(RESULTS, JSON.stringify(result, null, 2) + '\n');
  console.error(`wrote ${RESULTS}`);
}

// --------------------------------------------------------------- render --

const START = '<!-- measurements: generated by `node measure.mjs render`; do not hand-edit -->';
const END = '<!-- end measurements -->';

function render() {
  const r = JSON.parse(readFileSync(RESULTS, 'utf8'));
  const ok = (v, target) => (v != null && v < target ? 'met' : 'missed');
  const kb = b => `${Math.round(b / 102.4) / 10} KB`;
  const L = [];
  L.push(START, '');
  L.push(`Measured ${r.started.slice(0, 16).replace('T', ' ')} UTC, ${r.reps} repetitions, through the front door`
    + ` (${r.front}: Caddy, sqlib, Fuseki on one 4-CPU machine, client on the same machine, no network).`
    + ` Index: ${r.scale.features.toLocaleString('en')} features (${Object.entries(r.scale.layers).map(([k, v]) => `${k} ${v.toLocaleString('en')}`).join(', ')}).`
    + ' The design targets 15 million; these numbers are at this scale only.'
    + (r.load && /test-pattern/.test(r.load.input) ? ' Data: TEST DATA from `testdata/synth.py` (its own fids and cells), not the pattern-build release.' : ''), '');
  L.push('| Criterion | Measure | Result | Target | |', '| --- | --- | --- | --- | --- |');
  L.push(`| S3 | search + facets in parallel, ${r.s3.filters} filters × ${r.reps} | p50 ${r.s3.pair.p50} ms, p95 ${r.s3.pair.p95} ms | p95 < 500 ms | ${ok(r.s3.pair.p95, 500)} |`);
  L.push(`| | search alone | p50 ${r.s3.search.p50} ms, p95 ${r.s3.search.p95} ms | | |`);
  L.push(`| | facets alone | p50 ${r.s3.facets.p50} ms, p95 ${r.s3.facets.p95} ms | | |`);
  for (const t of r.s4.targets) {
    const target = t.target === 100000 ? ' | < 1 s, < 400 KB' : ' | ';
    const verdict = t.target === 100000 ? (t.hits >= 95000 ? ` | ${t.ms.p95 < 1000 && t.wireBytes < 409600 ? 'met' : 'missed'}` : ' | not measured at 100k') : ' | ';
    L.push(`| S4 | viewport fids, ${r.s4.layer}, ${t.target.toLocaleString('en')} target: ${t.rows.toLocaleString('en')} fids | p50 ${t.ms.p50} ms, p95 ${t.ms.p95} ms; ${kb(t.wireBytes)} ${t.encoding} (${kb(t.rawBytes)} raw)${target}${verdict} |`);
  }
  L.push(`| S13 | cell counts (res 5 to 8) and area counts (sa4, sa2, sa1), ${r.s3.filters} filters | p50 ${r.s13.all.p50} ms, p95 ${r.s13.all.p95} ms | p95 < 1 s | ${ok(r.s13.all.p95, 1000)} |`);
  for (const [k, v] of Object.entries(r.s13.cell)) L.push(`| | cell res ${k} | p50 ${v.p50} ms, p95 ${v.p95} ms | | |`);
  for (const [k, v] of Object.entries(r.s13.area)) L.push(`| | area ${k} | p50 ${v.p50} ms, p95 ${v.p95} ms | | |`);
  L.push(`| S9 | responses scanned for WKT | ${r.s9.withWkt.length} of ${r.s9.responses} (${kb(r.s9.bytes)}); export control ${r.s9.control.wktFound ? 'shows WKT' : 'shows NO WKT'} | 0 | ${r.s9.withWkt.length === 0 && r.s9.control.wktFound ? 'met' : 'missed'} |`);
  L.push(`| | feature detail | p50 ${r.feature.p50} ms, p95 ${r.feature.p95} ms | | |`);
  if (r.load) {
    L.push('', '| Load and index | |', '| --- | --- |');
    L.push(`| Input | ${r.load.input.split('/').pop()}, ${(r.load.inputBytes / 1e6).toFixed(0)} MB gzip, ${r.load.quads.toLocaleString('en')} quads |`);
    L.push(`| tdb2.tdbloader | ${r.load.tdbloaderSeconds} s, TDB2 ${(r.load.tdb2Bytes / 1e9).toFixed(2)} GB |`);
    L.push(`| shacltextindexer | ${r.load.indexerSeconds} s, Lucene ${(r.load.luceneBytes / 1e6).toFixed(0)} MB, taxonomy ${(r.load.taxonomyBytes / 1e6).toFixed(1)} MB |`);
  }
  L.push('', '| Correctness (R3, R11): filter | set | total kg / reference | keys compared | result |', '| --- | --- | --- | --- | --- |');
  for (const c of r.correctness) {
    const bad = Object.entries(c.comparisons).filter(([, d]) => d.length).map(([k, d]) => `${k}: ${d.length} differ`);
    const keys = Object.entries(c.keysCompared).map(([k, v]) => `${k} ${v}`).join(', ');
    L.push(`| ${c.filter} | ${c.set} | ${c.totalKg} / ${c.totalReference} | ${keys} | ${c.ok ? 'equal' : bad.join('; ') || 'totals differ'} |`);
  }
  if (r.matches) {
    L.push('', '| Match check (R2, partly) | params | kg | reference | reference by |', '| --- | --- | --- | --- | --- |');
    for (const m of r.matches) L.push(`| ${m.kind} | ${Object.entries(m.params).map(([k, v]) => `${k}=${v.replace(B, '')}`).join(' ')} | ${m.kg} | ${m.reference} | ${m.referenceBy} |`);
  }
  L.push('', END);
  return L.join('\n');
}

function writeReadme(check) {
  const text = readFileSync(README, 'utf8');
  const a = text.indexOf(START), b = text.indexOf(END);
  if (a < 0 || b < 0) throw new Error('README.md has no measurements markers');
  const next = text.slice(0, a) + render() + text.slice(b + END.length);
  if (check) {
    if (next !== text) { console.error('README.md is out of date: run node measure.mjs render'); process.exit(1); }
    return;
  }
  writeFileSync(README, next);
}

const cmd = process.argv[2];
if (cmd === 'collect') await collect();
else if (cmd === 'render') writeReadme(false);
else if (cmd === 'check') writeReadme(true);
else { console.error('usage: node measure.mjs collect|render|check'); process.exit(2); }
