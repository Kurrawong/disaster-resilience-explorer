// Run a recorded app session against Fuseki and QLever and compare the answers and times.
//
//   node compare.mjs CALLS.json [REPS]
//
// With DUMP=FILE it also writes each call's query text for each store, for throughput.mjs.
// REPS runs are measured per call, after WARMUP_RUNS unmeasured ones (default 0). Further settings:
//   DISTINCT=1   each distinct call once (the app repeats some, such as labels)
//   SHUFFLE=SEED the calls in a random order, the same for the same seed
//   VARIANT=1    each call with other search words (fire → flood, …) and its box moved 0.013° east
//                and north: a similar call that has not run, for warm-up
//   STORES       the stores to run, fuseki,qlever by default
//   DRY=1        run nothing: only write DUMP (with each call's session and repeat from pool.py)
//
// CALLS.json is the list of requests the app made (capture.cjs): each tool call names a query of
// pattern/kg/queries and its arguments. For Fuseki the call runs that query; for QLever it runs
// the queries of pattern/kg/qlever/queries that answer it (translate()), the page and, where
// Fuseki's answer carries a total, the count. Both get their text from sqlib's /substitute, so
// each store receives what sqlib would send it, and both are reached through the same kind of
// connection (KEEPALIVE_FUSEKI, KEEPALIVE_QLEVER: 1 to reuse connections, 0 for a new one per
// request).
// Environment: SQLIB (http://127.0.0.1:3046, a sqlib with constant parameters), FUSEKI (http://127.0.0.1:3331/pattern/sparql),
// QLEVER (http://127.0.0.1:7401/).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';

const here = import.meta.dirname;
const SQLIB = process.env.SQLIB ?? 'http://127.0.0.1:3046';
const FUSEKI = process.env.FUSEKI ?? 'http://127.0.0.1:3331/pattern/sparql';
const QLEVER = process.env.QLEVER ?? 'http://127.0.0.1:7401/';
const F = 'urn:jena:lucene:field#';
const agent = (on) => new http.Agent({ keepAlive: on === '1', maxSockets: 1 });
const AGENTS = { fuseki: agent(process.env.KEEPALIVE_FUSEKI ?? '1'), qlever: agent(process.env.KEEPALIVE_QLEVER ?? '0') };

function post(url, body, type, accept, store) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const req = http.request(url, { method: 'POST', agent: store && AGENTS[store], headers: { 'content-type': type, accept } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const PARTS = { 'pattern-export-rdf': ['pattern-export-rdf', 'pattern-export-rdf-geometry'] };
const lit = (v) => ({ type: 'literal', value: String(v) });
const iri = (v) => ({ type: 'uri', value: v });
const rows = (vars, list) => ({ head: { vars }, results: { bindings: list.map((r) => Object.fromEntries(vars.map((v, i) => [v, r[i]]).filter(([, x]) => x !== undefined))) } });

async function substitute(query, args, limits) {
  const r = await post(`${SQLIB}/substitute`, JSON.stringify({ query, arguments: args, limits }), 'application/json', 'application/json');
  if (r.status !== 200) throw new Error(`substitute ${r.status}: ${r.body.slice(0, 200)}`);
  return JSON.parse(r.body).query;
}

async function run(store, query) {
  const url = store === 'fuseki' ? FUSEKI : QLEVER;
  const graph = /^\s*(PREFIX[^\n]*\n\s*)*CONSTRUCT/i.test(query);
  const r = await post(url, `query=${encodeURIComponent(query)}`, 'application/x-www-form-urlencoded', graph ? 'application/n-triples' : 'application/sparql-results+json', store);
  if (r.status !== 200) throw new Error(`${store} ${r.status}: ${r.body.slice(0, 300)}`);
  // A CONSTRUCT answers triples: one binding per distinct line.
  if (graph) return { ms: r.ms, bindings: [...new Set(r.body.split('\n').filter(Boolean))].map((t) => ({ t: { value: t } })) };
  return { ms: r.ms, bindings: JSON.parse(r.body).results.bindings };
}

// ------------------------------------------------------------- translate --

/** The search words of a Lucene query string as QLever words. Field names (`docAll:`) and boosts
 *  (`^4`) go; fuzzy terms (`belconnen~1`) have no QLever counterpart and go too. A word given
 *  both plain and as a prefix (`10^4 OR 10*`) is kept as the prefix. A match-all `*` gives no word.
 *  At most two words. */
function words(q) {
  if (!q || q === '*') return [];
  const terms = q.replace(/\b\w+:/g, ' ').replace(/[()]/g, ' ').split(/\s+/)
    .filter((t) => t && t !== 'AND' && t !== 'OR' && !/~\d+$/.test(t)).map((t) => t.replace(/\^\d+$/, '').toLowerCase())
    // A match-all term (`*`, or `docAll:*` once its field is gone) is no search word: the call takes the 0-word query.
    .filter((t) => t && t !== '*');
  const out = new Map();
  for (const t of terms) {
    const stem = t.replace(/\*$/, '');
    if (!out.has(stem) || t.endsWith('*')) out.set(stem, t);
  }
  return [...out.values()].slice(0, 2);
}

/** The CQL2-JSON filter as QLever parameters. */
function filters(f, p = {}) {
  if (!f) return p;
  if (f.op === 'and') { for (const x of f.args) filters(x, p); return p; }
  const field = f.args[0].property?.replace(F, '');
  const v = f.args[1];
  if (f.op === 's_intersects') p.bbox = v.bbox;
  else if (f.op === 'in') p[field] = v;
  else if (f.op === '=') p[field] = [v];
  else throw new Error(`filter ${f.op}`);
  return p;
}

/** The QLever queries and arguments for one tool call: [{ file, args, limits, total? }]. */
function translate(name, params) {
  const get = (k) => params.get(k);
  // facet and documents-query name their Lucene index: the reference index holds the features and
  // the classification items, the instance index the text items and the addresses.
  const ref = (get('index') ?? (name === 'facet' ? 'reference' : 'instance')) === 'reference';
  if (name === 'facet') name = ref ? 'features-facet' : 'documents-facet';
  else if (name === 'documents-query' && ref) name = 'reference-documents-query';
  const w = words(get('query'));
  const p = filters(get('filter') ? JSON.parse(get('filter')) : null);
  const wordArgs = w.map((x, i) => rows([`000w${i + 1}`], [[lit(x)]]));
  const bbox = p.bbox ?? p.location ?? p.addrLocation;
  const dbl = (x) => ({ type: 'literal', value: String(x), datatype: 'http://www.w3.org/2001/XMLSchema#double' });
  const int = (x) => ({ type: 'literal', value: String(x), datatype: 'http://www.w3.org/2001/XMLSchema#integer' });
  const box = bbox ? [rows(['x0', 'y0', 'x1', 'y1'], [bbox.map(dbl)])] : [];
  const fbox = box;
  const one = (v, list, mk) => (list ? [rows([v], list.map((x) => [mk(x)]))] : []);
  const n = w.length;
  if (name.startsWith('features-')) {
    const args = [...wordArgs, ...fbox, ...one('layer', p.layer, lit), ...one('fid', p.fid, int), ...one('anc', p.ancSte, iri)];
    const sfx = `${n}${bbox ? '-box' : ''}${p.ancSte ? '-anc' : ''}`;
    if (name === 'features-query') return [{ file: `features-query-${sfx}`, args, limits: [{ name: '1', value: Number(get('limit') ?? 50) }] }, { file: `features-count-${sfx}`, args, total: true }];
    // The facet's branches take the layer and ancestor lists again, under names of their own (gen.py).
    if (name === 'features-facet') return [{ file: `features-facet-${sfx}`, args: [...args, ...(p.ancSte ? [...one('layer2', p.layer, lit), ...one('anc2', p.ancSte, iri)] : [])] }];
    if (name === 'features-fids') return [{ file: 'features-fids', args, limits: [{ name: '1', value: Number(get('limit') ?? 200000) }] }];
  }
  if (name === 'addresses-query') {
    // With no words, the box is four constant parameters (addresses-query-0-box).
    const cbox = bbox && n === 0 ? ['x0', 'y0', 'x1', 'y1'].map((v, i) => rows([`000${v}`], [[dbl(bbox[i])]])) : box;
    const args = [...wordArgs, ...cbox, ...one('ste', p.addrSte, iri)];
    const sfx = `${n}${bbox ? '-box' : ''}`;
    return [{ file: `addresses-query-${sfx}`, args, limits: [{ name: '1', value: Number(get('limit') ?? 50) }] }, { file: `addresses-count-${sfx}`, args, total: true }];
  }
  if (name.startsWith('documents-') || name === 'reference-documents-query') {
    // The classes of the documents in Fuseki's reference and instance indexes (config.ttl).
    const REFERENCE = ['https://example.org/asgs/stat/def#ClassificationItem'];
    const INSTANCE = ['https://example.org/asgs/text/def#WikipediaArticle', 'https://example.org/asgs/places/def#HeritagePlace', 'https://example.org/asgs/places/def#DisasterEvent'];
    // Fuseki's reference index holds the classification items: QLever finds them by their type.
    if (name.startsWith('reference-')) p.docType ??= ['https://example.org/asgs/stat/def#ClassificationItem'];
    const args = [...wordArgs, ...one('class', name.startsWith('reference-') ? REFERENCE : INSTANCE, iri), ...one('type', p.docType, iri), ...one('area', p.docSa2, iri)];
    const sfx = `${n}${p.docSa2 ? '-area' : ''}`;
    if (name.endsWith('documents-query')) return [{ file: `documents-query-${sfx}`, args, limits: [{ name: '1', value: Number(get('limit') ?? 50) }] }, { file: `documents-count-${sfx}`, args, total: true }];
    return [{ file: `documents-facet-${sfx}`, args }];
  }
  return null; // runs unchanged (queries/<name>.rq)
}

/** The Fuseki arguments of a tool call: each URL parameter fills the VALUES variable of its name.
 *  A VALUES clause of several variables gets one row; one of a single variable a row per value. */
async function jenaArgs(text, params) {
  const r = await post(`${SQLIB}/detect-inputs`, JSON.stringify({ query: text }), 'application/json', 'application/json');
  const groups = JSON.parse(r.body).valuesInputs;
  const val = (v) => (/^https?:\/\//.test(v) ? iri(v) : lit(v));
  const out = [];
  for (const g of groups) {
    const have = g.filter((v) => params.has(v));
    if (!have.length) continue;
    if (g.length === 1) out.push(rows(g, params.getAll(g[0]).map((v) => [val(v)])));
    else out.push(rows(g, [g.map((v) => (params.has(v) ? val(params.get(v)) : undefined))]));
  }
  return out;
}

// ------------------------------------------------------------- compare --

// Numbers compare by value: QLever returns an xsd:integer as xsd:int, and writes decimals and doubles
// in its own form. Each numeric literal becomes its number, rounded to 9 significant digits.
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const NUMERIC = new Set(['int', 'integer', 'long', 'short', 'byte', 'decimal', 'double', 'float', 'nonNegativeInteger', 'positiveInteger']);
const num = (v, dt) => (dt?.startsWith(XSD) && NUMERIC.has(dt.slice(XSD.length)) && Number.isFinite(Number(v)) ? `n:${Number(Number(v).toPrecision(9))}` : null);
// A WKT literal's coordinates are rounded to 6 decimal places (about 0.1 m): QLever stores points in
// its own form and writes 145.227127 where Fuseki writes 145.227126999999.
const WKT = 'http://www.opengis.net/ont/geosparql#wktLiteral';
const wkt = (v, dt) => (dt === WKT ? `w:${v.replace(/-?\d+\.\d+/g, (x) => String(Number(Number(x).toFixed(6))))}` : null);
const norm = (v) => num(v.value, v.datatype) ?? wkt(v.value ?? '', v.datatype)
  ?? (v.value ?? '').replace(/"([^"]*)"\^\^<([^>]+)>/g, (m, x, dt) => num(x, dt) ?? wkt(x, dt) ?? m);
const key = (b) => JSON.stringify(Object.fromEntries(Object.entries(b).map(([k, v]) => [k, norm(v)]).sort()));

const OTHER = { fire: 'flood', belconnen: 'gungahlin', northbourne: 'ainslie', 10: '12' };
/** A similar call: other search words, and every box moved 0.013° east and north. */
function variant(url) {
  const u = new URL(url);
  const q = u.searchParams.get('query');
  if (q && q !== '*') u.searchParams.set('query', q.replace(/[a-z0-9]+/g, (w) => OTHER[w] ?? w));
  const f = u.searchParams.get('filter');
  if (f) u.searchParams.set('filter', f.replace(/"bbox":\[([^\]]*)\]/g, (_, b) => `"bbox":[${b.split(',').map((x) => Number(x) + 0.013).join(',')}]`));
  return u.toString();
}
/** A seeded shuffle (mulberry32), so a run can be repeated in the same order. */
function shuffle(xs, seed) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
}

async function main() {
  let calls = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const reps = Number(process.argv[3] ?? 3), warmups = Number(process.env.WARMUP_RUNS ?? 0);
  const stores = (process.env.STORES ?? 'fuseki,qlever').split(',');
  if (process.env.DISTINCT === '1') {
    const seen = new Set();
    calls = calls.filter((c) => { const k = c.url + (c.body ?? ''); return !seen.has(k) && seen.add(k); });
  }
  if (process.env.VARIANT === '1') calls = calls.map((c) => ({ ...c, url: variant(c.url) }));
  if (process.env.SHUFFLE) calls = shuffle([...calls], Number(process.env.SHUFFLE));
  const results = [], dump = [];
  for (const c of calls) {
    const u = new URL(c.url);
    const m = u.pathname.match(/\/tools\/asgs-pattern\/([\w-]+)$/);
    // An /api/execute call names a stored query and gives its sqlib arguments: both stores run it.
    const ex = u.pathname.endsWith('/api/execute') && c.body ? JSON.parse(c.body) : null;
    if (!m && !ex) continue;
    const name = m ? m[1] : ex.targetId.split(':').pop();
    // A call that names its Lucene index is reported per index ("facet reference"), as the two
    // indexes answer different kinds of call.
    const label = m && u.searchParams.get('index') ? `${name} ${u.searchParams.get('index')}` : name;
    const jena = readFileSync(join(here, '../queries', `${name}.rq`), 'utf8');
    const jargs = ex ? ex.arguments ?? [] : await jenaArgs(jena, u.searchParams);
    const fq = await substitute(jena, jargs, ex?.limits ?? []);
    // A query with a QLever version of its own in queries/ (same name) runs that, with the same arguments.
    // pattern-export-rdf's QLever version is two queries (gen.py); their answers together are the call's.
    const own = existsSync(join(here, 'queries', `${name}.rq`))
      ? (PARTS[name] ?? [name]).map((file) => ({ file, args: jargs, same: false, rows: true })) : null;
    const plan = (ex ? own : translate(name, u.searchParams) ?? own) ?? [{ file: null, same: true }];
    const qq = [];
    for (const s of plan) {
      const text = s.same ? jena : readFileSync(join(here, 'queries', `${s.file}.rq`), 'utf8');
      qq.push({ ...s, query: s.same ? fq : await substitute(text, s.args, s.limits ?? []) });
    }
    dump.push({ name: label, session: c.session, repeat: c.repeat, fuseki: fq, qlever: qq.map((q) => q.query) });
    if (process.env.DRY === '1') continue;
    const r = { name: label, call: ex ? JSON.stringify(ex.arguments ?? []).slice(0, 160) : decodeURIComponent(u.search).slice(0, 160), qlever: plan.map((s) => s.file ?? name), fusekiMs: [], qleverMs: [] };
    try {
      let fz, ql;
      for (let i = 0; i < warmups + reps; i++) {
        if (stores.includes('fuseki')) { fz = await run('fuseki', fq); if (i >= warmups) r.fusekiMs.push(fz.ms); }
        if (stores.includes('qlever')) {
          let ms = 0; ql = [];
          for (const q of qq) { const x = await run('qlever', q.query); ms += x.ms; ql.push(x); }
          if (i >= warmups) r.qleverMs.push(ms);
        }
      }
      if (!fz || !ql) { results.push(r); continue; }
      r.fusekiRows = fz.bindings.length;
      r.qleverRows = ql.reduce((n, x) => n + x.bindings.length, 0);
      const fTotal = fz.bindings[0]?.total?.value;
      const qTotal = ql.find((_, i) => qq[i].total)?.bindings[0]?.total?.value;
      if (fTotal !== undefined) r.total = { fuseki: Number(fTotal), qlever: Number(qTotal) };
      if (plan[0].same || plan[0].rows) {
        const fk = new Set(fz.bindings.map(key)), qk = new Set(ql.flatMap((x) => x.bindings.map(key)));
        r.sameRows = fk.size === qk.size && [...fk].every((k) => qk.has(k));
      }
      else if (name === 'facet' || name.endsWith('-facet')) {
        const fc = Object.fromEntries(fz.bindings.map((b) => [b.value?.value, Number(b.count?.value)]));
        const qc = Object.fromEntries(ql[0].bindings.map((b) => [b.value?.value ?? b.type?.value, Number(b.count?.value)]));
        r.facet = { fuseki: fc, qlever: qc };
      } else {
        const fi = new Set(fz.bindings.map((b) => b.iri?.value ?? b.fid?.value));
        const qi = ql[0].bindings.map((b) => b.iri?.value ?? b.fid?.value);
        r.overlap = `${qi.filter((x) => fi.has(x)).length}/${fi.size}`;
      }
    } catch (e) { r.error = String(e.message ?? e).slice(0, 300); }
    results.push(r);
    console.log(JSON.stringify(r).slice(0, 400));
  }
  writeFileSync(process.env.OUT ?? 'compare.json', JSON.stringify(results, null, 1));
  if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify(dump));
}

main();
