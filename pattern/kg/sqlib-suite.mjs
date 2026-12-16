// Register sqlib tests and a benchmark for the published asgs-pattern queries, against the
// Fuseki backend, so they run from sqlib's web app (Tests and Bench) or its API.
//
//   SQLIB_URL=http://127.0.0.1:3035 node sqlib-suite.mjs            tests and benchmark
//   SQLIB_URL=http://127.0.0.1:3035 node sqlib-suite.mjs --golden   record expected results again
//   SQLIB_URL=http://127.0.0.1:3035 node sqlib-suite.mjs --bench    also run the benchmark
//
// Each case is an argument set for one query. A test with `golden` compares the whole result
// with the result recorded when the test was written (bindings, unordered); without it, the test
// is a smoke test: the query runs and gives no error. Every case has a time budget
// (maxDurationMs): a correct result that takes longer fails as slow. Tests carry the tag
// urn:asgs-pattern:tag:suite, so `POST /tests/run {"tags":[...]}` runs them all.
// Running it again leaves existing tests as they are, so they stay regression tests; --golden
// records every case's arguments and expected result again as new versions.
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');
const LIBRARY = 'urn:asgs-pattern:library:kg';
const BACKEND = 'urn:asgs-pattern:backend:fuseki';
const TAG = 'urn:asgs-pattern:tag:suite';
const golden = process.argv.includes('--golden');
const query = name => `urn:asgs-pattern:query:${name}`;
const F = 'urn:jena:lucene:field#';

/** name, query, arguments (one VALUES variable each), budget in ms, golden comparison or smoke. */
const FT = ['index', 'fields', 'query', 'filter', 'sort', 'limit', 'offset', 'after'];
const FF = ['index', 'fields', 'query', 'facets', 'filter', 'maxValues'];
const FD = ['fields', 'query', 'facets', 'filter', 'maxValues'];
const DQ = ['index', 'fields', 'query', 'filter', 'sort', 'limit', 'offset'];
const FIDS = ['fields', 'query', 'filter', 'limit'];
const NAME_FIELDS = JSON.stringify([F + 'label', F + 'labelPrefix', F + 'codePrefix']);
const eq = (field, v) => ({ op: '=', args: [{ property: F + field }, v] });
const cql = (...xs) => JSON.stringify(xs.length === 1 ? xs[0] : { op: 'and', args: xs });

/** name, query, arguments (tuple: the query's one VALUES row), budget in ms, golden comparison or smoke. */
const CASES = [
  { name: 'gold-rush-types', query: 'facet', tuple: FF, args: { index: 'instance', query: '"gold rush"', facets: JSON.stringify([F + 'docType']) }, budget: 500, golden: true,
    description: 'The phrase "gold rush" matches 265 Wikipedia articles and 238 heritage places (5 of them Queensland).' },
  { name: 'all-types', query: 'facet', tuple: FF, args: { index: 'instance', query: '*', facets: JSON.stringify([F + 'docType']) }, budget: 500, golden: true,
    description: '12,400 articles, 4,226 heritage places (1,797 Queensland), 673 disaster events and 260 classification items in the documents index.' },
  { name: 'canadian-article', query: 'documents-item', args: { item: 'https://example.org/asgs/text/wikipedia/Q5029628' }, budget: 300, golden: true,
    description: 'The article on Canadian, Victoria: its attributes, suburb and SA2.' },
  { name: 'mount-gipps-mesh-blocks', query: 'documents-item-fids', args: { item: 'https://example.org/asgs/text/wikipedia/Q24189221' }, budget: 300, golden: true,
    description: 'Mount Gipps is one Mesh Block.' },
  { name: 'convent-heritage-item', query: 'documents-item', args: { item: 'https://example.org/asgs/places/vhr/H0507' }, budget: 300, golden: true,
    description: 'VHR H0507: attributes, themes, categories, architect and its Mesh Block.' },
  { name: 'braid-sa2', query: 'features-query', tuple: FT, args: { fields: NAME_FIELDS, query: 'braid*', filter: cql(eq('layer', 'sa2')), limit: '5' }, budget: 500, golden: true,
    description: 'A prefix search for braid at SA2 finds Braidwood only.' },
  { name: 'big-new-sa2', query: 'features-query', tuple: FT,
    args: { filter: cql(eq('layer', 'sa2'), { op: '>', args: [{ property: F + 'area' }, 10000] }, { op: 'not', args: [eq('changeLabel', 'No change')] }), limit: '50' },
    budget: 500, golden: true, description: 'SA2s over 10,000 km² that changed since Edition 3, from a CQL2-JSON filter.' },
  { name: 'flood-events-text', query: 'documents-query', tuple: DQ, args: { query: 'flood*', filter: cql(eq('docType', 'https://example.org/asgs/places/def#DisasterEvent')), limit: '20' }, budget: 500,
    description: 'Disaster events matching flood, first page.' },
  { name: 'sydney-mesh-block-fids', query: 'features-fids', tuple: FIDS,
    args: { filter: cql(eq('layer', 'mb'), { op: 's_intersects', args: [{ property: F + 'location' }, { bbox: [150.6, -34.1, 151.4, -33.6] }] }) }, budget: 2000,
    description: 'Every Mesh Block fid in the Sydney region box (about 54,000), from the fidKey doc value.' },
  { name: 'mesh-blocks-per-sa3', query: 'features-facet-drilldown', tuple: FD, args: { filter: cql(eq('layer', 'mb')), facets: JSON.stringify([F + 'ancSa3']) }, budget: 2000,
    description: 'Mesh Blocks per SA3 for all of Australia, the area-shading overview.' },
  { name: 'canadian-text', query: 'documents-text', args: { item: 'https://example.org/asgs/text/wikipedia/Q5029628' }, budget: 300,
    description: 'The full text of one item, as the item panel fetches it.' },
  { name: 'braidwood-managers', query: 'item-values', tuple: ['dataset', 'item', 'measure', 'fields', 'query', 'filter', 'limit'],
    args: { dataset: 'https://example.org/asgs/stat/dataset/census2021-occupation', item: 'https://example.org/asgs/class/anzsco/1', measure: 'https://example.org/asgs/stat/measure/persons', filter: cql(eq('layer', 'sa2'), eq('code', '101021007')) },
    budget: 500, golden: true, description: 'Managers in SA2 Braidwood (Census 2021 G60): one Ed3 row, ratio 1, with the table total.' },
  { name: 'stats-vocabulary', query: 'stats-catalogue', args: {}, budget: 500, golden: true,
    description: '13 datasets with their levels and completeness, 25 measures with their kind.' },
  { name: 'ballarat-council-mesh-blocks', query: 'region-fids', args: { region: 'https://example.org/asgs/ed4/lga/20570' }, budget: 1500,
    description: 'The Mesh Blocks within the City of Ballarat (Ed4 LGA 20570).' },
];

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const lit = value => ({ type: /^https?:\/\//.test(value) ? 'uri' : 'literal', value });

async function argumentSet(c) {
  const name = `suite ${c.name}`;
  // A query whose VALUES slot is one row of several variables (the raw luc:query tools) takes one
  // binding over all of them; the variables left out of the row are UNDEF.
  const tupleBindings = c.tuple
    ? [{ variables: c.tuple, rows: [{ values: Object.fromEntries(Object.entries(c.args).map(([k, v]) => [k, lit(v)])) }] }]
    : Object.entries(c.args).map(([k, v]) => ({ variables: [k], rows: [{ values: { [k]: lit(v) } }] }));
  // GET /argument-sets returns an array. Reading .items of it found nothing, so each run made new sets.
  const listed = await call('GET', `/argument-sets/?libraryId=${encodeURIComponent(LIBRARY)}&preferTarget=${encodeURIComponent(query(c.query))}&limit=500`);
  const found = (Array.isArray(listed) ? listed : listed.items ?? []).find(s => s.name === name);
  if (found && !golden) return found.currentVersionId;
  if (found) {
    const v = await call('POST', `/argument-sets/${encodeURIComponent(found.id)}/versions`, { tupleBindings });
    return v.id ?? v.currentVersionId ?? found.currentVersionId;
  }
  const s = await call('POST', '/argument-sets/', { name, description: c.description, libraryId: LIBRARY, scope: 'query', targetId: query(c.query), tupleBindings });
  return s.currentVersionId;
}

async function expectedFor(c) {
  const q = new URLSearchParams(c.args);
  const res = await fetch(`${api}/tools/asgs-pattern/${c.query}?${q}`);
  if (!res.ok) throw new Error(`${c.query}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return await res.text();
}

async function ensureTest(c) {
  const list = await call("GET", `/tests/?library=${encodeURIComponent(LIBRARY)}&limit=200`);
  let test = (list.items ?? list).find?.(x => x.name === c.name);
  // A test whose query was replaced is deleted and written again for the new query.
  if (test && test.subject !== query(c.query)) {
    await call('DELETE', `/tests/${encodeURIComponent(test.id)}`);
    test = null;
  }
  if (test && c.description && test.description !== c.description) await call('PUT', `/tests/${encodeURIComponent(test.id)}`, { description: c.description });
  if (!test) test = await call('POST', '/tests/', { name: c.name, description: c.description, subject: query(c.query), subjectKind: 'query', isPartOf: [LIBRARY], tags: [TAG] });
  const id = test.id;
  const argumentSetVersion = await argumentSet(c);
  // An existing test keeps its recorded expectation; --golden records it again.
  if (test.currentVersion && !golden) return { id, argumentSetVersion };
  const expected = c.golden ? await expectedFor(c) : null;
  const body = {
    expectationKind: c.golden ? 'bindings' : 'smoke', backend: BACKEND, timeoutMs: 30000,
    cases: [{ name: c.name, argumentSetVersion, expected, expectedFormat: c.golden ? 'application/sparql-results+json' : null, ordered: false, maxDurationMs: c.budget }],
    comment: golden ? 'expected results recorded again' : 'from pattern/kg/sqlib-suite.mjs',
  };
  await call('POST', `/tests/${encodeURIComponent(id)}/versions`, body);
  return { id, argumentSetVersion };
}

if (!(await call('GET', `/tags/${encodeURIComponent(TAG)}`).catch(() => null))) {
  await call('POST', '/tags/', { id: TAG, name: 'asgs-pattern suite', description: 'Tests of the Area Brief tools.', isPartOf: LIBRARY });
}
const made = [];
for (const c of CASES) made.push({ ...c, ...(await ensureTest(c)) });
console.log(`${made.length} tests in ${LIBRARY}, tag ${TAG}`);

// One benchmark experiment: every case's query and argument set, 10 repeats after 2 warm-up runs.
const benchId = 'urn:asgs-pattern:benchmark:tools';
let bench = await call('GET', `/benchmark-experiments/${encodeURIComponent(benchId)}`).catch(() => null);
if (!bench) bench = await call('POST', '/benchmark-experiments/', { id: benchId, name: 'asgs-pattern tools', description: 'The Area Brief\'s stored queries on Fuseki with Lucene, one input each.', isPartOf: LIBRARY });
// A benchmark pins each subject to a query version, so a run measures exactly that text. With
// --bench, a new frozen version of the experiment is made from the current query versions and run.
if (process.argv.includes('--bench')) {
const versionOf = async name => (await call('GET', `/queries/${encodeURIComponent(query(name))}`)).currentVersion;
const subjectSpecs = [];
for (const m of made) subjectSpecs.push({ subject: await versionOf(m.query), inputs: [m.argumentSetVersion], backends: [BACKEND] });
const bv = await call('POST', `/benchmark-experiments/${encodeURIComponent(benchId)}/versions`, {
  subjectSpecs, repeats: 10, warmupRuns: 2, timeoutMs: 30000, executionStrategy: 'sequential', randomizeOrder: false, abortOnError: false,
});
await call('POST', `/benchmark-experiments/${encodeURIComponent(benchId)}/versions/${bv.version}/freeze`, {});
console.log(`benchmark ${benchId} v${bv.version}: ${made.length} subjects, 10 repeats after 2 warm-up runs, frozen`);
const r = await call('POST', `/benchmark-experiments/${encodeURIComponent(benchId)}/versions/${bv.version}/run`, {});
const obs = await call('GET', `/benchmark-experiments/runs/${encodeURIComponent(r.run.id)}/observations`);
const byInput = new Map(made.map(m => [m.argumentSetVersion, m.name]));
const groups = new Map();
for (const o of obs.items ?? obs) (groups.get(byInput.get(o.argumentSetVersion)) ?? groups.set(byInput.get(o.argumentSetVersion), []).get(byInput.get(o.argumentSetVersion))).push(o.durationMs);
console.log(`run ${r.run.id}: ${r.run.runStatus}`);
for (const [name, ms] of groups) {
  ms.sort((a, b) => a - b);
  console.log(`  ${name.padEnd(26)} median ${ms[ms.length >> 1].toFixed(1).padStart(7)} ms   max ${ms.at(-1).toFixed(1).padStart(7)} ms`);
}
}

const run = await call('POST', '/tests/run', { tags: [TAG], match: 'any' });
console.log(`tests: ${run.passed} passed, ${run.failed} failed of ${run.requested}`);
for (const r of run.results ?? run.tests ?? []) if (!r.passed) console.log('  FAIL', r.name ?? r.test ?? r.id, JSON.stringify(r).slice(0, 300));
