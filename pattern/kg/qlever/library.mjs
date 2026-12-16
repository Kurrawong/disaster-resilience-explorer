// Register the QLever queries of the Fuseki and QLever benchmark in sqlib, so the queries that ran
// can be read after the QLever index is gone: the backend `urn:asgs-pattern:backend:qlever`, the
// library `urn:asgs-pattern:library:qlever-bench`, and each queries/*.rq as a query of it. The
// Fuseki side of the benchmark ran the stored queries of the library `urn:asgs-pattern:library:kg`
// (pattern/kg/bootstrap.mjs). Idempotent: running it again adds a version only where a text changed,
// updates a description that changed, and deletes a query whose file is gone.
//
//   SQLIB_URL=http://127.0.0.1:3035 node pattern/kg/qlever/library.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');
const LIBRARY = 'urn:asgs-pattern:library:qlever-bench';
const BACKEND = 'urn:asgs-pattern:backend:qlever';
const queryId = (name) => `urn:asgs-pattern:qlever-query:${name}`;

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const at = (id) => encodeURIComponent(id);
async function ensure(path, body) {
  if (await call('GET', `${path}/${at(body.id)}`)) return 'unchanged';
  await call('POST', path, body);
  return 'created';
}
/** Create the item, or bring an existing one's name and description up to date (sent as the whole body). */
async function ensureNamed(path, body) {
  const stored = await call('GET', `${path}/${at(body.id)}`);
  if (!stored) { await call('POST', path, body); return 'created'; }
  if (stored.name === body.name && stored.description === body.description) return 'unchanged';
  const { id: _id, ...rest } = body;
  await call('PUT', `${path}/${at(body.id)}`, rest);
  return 'renamed';
}

/** Each queries/*.rq: its name, text and description (queries/descriptions.json, which gen.py writes). */
const descriptions = JSON.parse(readFileSync(join(here, 'queries', 'descriptions.json'), 'utf8'));
const texts = new Map(readdirSync(join(here, 'queries')).filter((f) => f.endsWith('.rq')).sort().map((f) => {
  const name = f.slice(0, -3);
  return [name, { text: readFileSync(join(here, 'queries', f), 'utf8'), description: descriptions[name] ?? '' }];
}));

const report = {
  backend: await ensureNamed('/backends', {
    id: BACKEND, name: 'Disaster Resilience Explorer KG (QLever)', backendType: 'http',
    endpoint: process.env.QLEVER_QUERY_URL ?? 'http://qlever:7001/', queryMethod: 'post',
    description: 'QLever with the national Disaster Resilience Explorer KG, its materialised views (pattern/kg/qlever/views.json) and a BM25 text index, '
      + 'built for the benchmark of 2026-12-11 and then deleted: no server answers at this endpoint.',
  }),
  library: await ensureNamed('/libraries', {
    id: LIBRARY, name: 'Disaster Resilience Explorer: QLever benchmark queries',
    description: 'The QLever queries that answered the app\'s calls in the Fuseki and QLever benchmark of 2026-12-11 '
      + '(pattern/kg/qlever/README.md; results in pattern/kg/measurements/qlever-bench/). Written by pattern/kg/qlever/gen.py: '
      + 'one query per call shape, word count and optional filter, because QLever\'s text search takes its words as constants. '
      + 'Fuseki ran the stored queries of the library urn:asgs-pattern:library:kg.',
    defaultBackend: BACKEND,
  }),
  queries: {},
};
for (const [name, { text, description }] of texts) {
  const id = queryId(name);
  let outcome = await ensure('/queries', { id, name, description, isPartOf: [LIBRARY], defaultBackend: BACKEND });
  if (outcome === 'unchanged' && (await call('GET', `/queries/${at(id)}`))?.description !== description) {
    await call('PUT', `/queries/${at(id)}`, { description });
    outcome = 'described';
  }
  const versions = (await call('GET', `/queries/${at(id)}/versions`)) ?? [];
  if (versions.at(-1)?.queryString !== text) {
    await call('POST', `/queries/${at(id)}/versions`, { queryVersion: { queryString: text, comment: 'pattern/kg/qlever/library.mjs' } });
    if (outcome === 'unchanged') outcome = 'versioned';
  }
  report.queries[name] = outcome;
}
const all = (await call('GET', `/queries/?library=${at(LIBRARY)}&limit=500`)) ?? [];
for (const q of all.items ?? all) {
  if (q.id?.startsWith(queryId('')) && !texts.has(q.name)) {
    await call('DELETE', `/queries/${at(q.id)}`);
    report.queries[q.name] = 'deleted';
  }
}
console.log(JSON.stringify(report, null, 2));
