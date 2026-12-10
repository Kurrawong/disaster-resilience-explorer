// Register asgs-rdf in sqlib (dec-viewer-via-sqlib-http): the Fuseki backend,
// one library, the viewer's queries from queries/*.rq and wrybill's named
// queries, each as a query with a version. Running it again only adds a
// version where a query's text changed. The catalogue is held in memory
// (compose.yaml), so after a restart this rebuilds it.
//
//   SQLIB_URL=http://127.0.0.1:3025 WRYBILL=../../wrybill node bootstrap-sqlib.mjs
//
// `node bootstrap-sqlib.mjs --bundle dist/bootstrap-sqlib.mjs` writes a copy of
// this script with every query text inside it, which needs only Node 18 or later
// and no checkout: the VM runs that copy after each sqlib start.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const here = import.meta.dirname ?? dirname(new URL(import.meta.url).pathname);
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3025').replace(/\/$/, '');
const wrybill = resolve(here, process.env.WRYBILL ?? '../../wrybill');
/** The query texts, filled in by --bundle; null reads them from the checkout. */
const BUNDLED = null;
const FUSEKI = process.env.FUSEKI_QUERY_URL ?? 'http://fuseki:3030/asgs/sparql';

export const LIBRARY = 'urn:asgs-rdf:library:viewer';
export const BACKEND = 'urn:asgs-rdf:backend:fuseki';
export const queryId = name => `urn:asgs-rdf:query:${name}`;

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const at = id => encodeURIComponent(id);

async function ensure(path, body) {
  if (await call('GET', `${path}/${at(body.id)}`)) return 'unchanged';
  await call('POST', path, body);
  return 'created';
}

async function texts() {
  if (BUNDLED) return new Map(Object.entries(BUNDLED));
  const map = new Map();
  for (const f of readdirSync(join(here, 'queries')).filter(f => f.endsWith('.rq')).sort()) {
    map.set(f.slice(0, -3), readFileSync(join(here, 'queries', f), 'utf8'));
  }
  const { QUERIES } = await import(join(wrybill, 'packages/core/src/sparql/queries.ts'));
  for (const [name, text] of Object.entries(QUERIES)) map.set(name, text);
  return map;
}

const bundleAt = process.argv.indexOf('--bundle');
if (bundleAt > 0) {
  const out = resolve(process.argv[bundleAt + 1]);
  const own = readFileSync(new URL(import.meta.url), 'utf8');
  const all = Object.fromEntries(await texts());
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, own.replace('const BUNDLED = null;', () => `const BUNDLED = ${JSON.stringify(all, null, 2)};`));
  console.log(`${out}: ${Object.keys(all).length} queries`);
  process.exit(0);
}

const report = {};
report.backend = await ensure('/backends', {
  id: BACKEND, name: 'ASGS Edition 4 (Fuseki with Lucene)', backendType: 'http',
  endpoint: FUSEKI, queryMethod: 'post',
  description: 'Jena Fuseki holding the asgs-rdf data, vocabulary and provenance graphs, with a Lucene index of region labels and codes.',
});
report.library = await ensure('/libraries', {
  id: LIBRARY, name: 'asgs-rdf viewer',
  description: 'The queries the asgs-rdf viewer runs, and the wrybill queries that draw the AUS to SA2 hierarchy.',
  defaultBackend: BACKEND, allowedBackends: [BACKEND],
});

// The viewer's queries, then wrybill's under their own names.
report.queries = {};
for (const [name, text] of await texts()) {
  const id = queryId(name);
  let outcome = await ensure('/queries', { id, name, isPartOf: [LIBRARY], defaultBackend: BACKEND });
  const versions = (await call('GET', `/queries/${at(id)}/versions`)) ?? [];
  const current = versions.at(-1);
  if (!current || current.queryString !== text) {
    await call('POST', `/queries/${at(id)}/versions`, { queryVersion: { queryString: text, comment: 'bootstrap-sqlib.mjs' } });
    if (outcome === 'unchanged') outcome = 'versioned';
  }
  report.queries[name] = outcome;
}
console.log(JSON.stringify(report, null, 2));
