// Option B: Oxigraph in the browser over the ASGS N-Quads (dec-two-viewer-options).
// wrybill draws the hierarchy through its own named queries, run here by an
// Oxigraph-backed Runner (dec-viewer-vite-wrybill).
import '@wrybill/canvas';
import { Parser, type Quad } from 'n3';
import {
  buildTree, buildVocab, loadScheme, prefixesFor, substitute,
  QUERIES, type Parameters, type QueryName, type Row, type Runner, type View,
} from '@wrybill/core';
import init, { Store } from 'oxigraph/web.js';
import wasmUrl from 'oxigraph/web_bg.wasm?url';

const SCHEME = 'https://example.org/asgs/ed4/scheme';
const DATA = { core: 'data/asgs-ed4-core.nq.gz.b64.txt', full: 'data/asgs-ed4.nq.gz.b64.txt' } as const;
type DataSet = keyof typeof DATA;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ms = (n: number) => n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`;
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e6 ? 2 : 1)} MB`;

/** Every query sees the union of the named graphs, as wrybill's queries name no graph. */
const OPTIONS = { use_default_graph_as_union: true };

class OxigraphRunner implements Runner {
  constructor(readonly store: Store) {}
  select(name: QueryName, params?: Parameters): Promise<Row[]> { return this.selectText(QUERIES[name], params); }
  construct(name: QueryName, params?: Parameters): Promise<Quad[]> { return this.constructText(QUERIES[name], params); }
  async selectText(query: string, params?: Parameters): Promise<Row[]> {
    const json = this.store.query(substitute(query, params), { ...OPTIONS, results_format: 'application/sparql-results+json' }) as string;
    return (JSON.parse(json) as { results: { bindings: Row[] } }).results.bindings;
  }
  async constructText(query: string, params?: Parameters): Promise<Quad[]> {
    const nt = this.store.query(substitute(query, params), { ...OPTIONS, results_format: 'application/n-triples' }) as string;
    return new Parser({ format: 'N-Triples' }).parse(nt);
  }
}

// --- loading, with each stage timed -------------------------------------------------

const timeline = $('timeline');
function stage(label: string, value: string, cls = '') {
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.innerHTML = `<b>${esc(label)}</b>${esc(value)}`;
  timeline.append(li);
  return li;
}

let store: Store | undefined;
let runner: OxigraphRunner | undefined;
let busy = false;
const wasmReady = (async () => {
  const t = performance.now();
  await init({ module_or_path: wasmUrl });
  return performance.now() - t;
})();

async function sizeOf(set: DataSet) {
  try {
    const res = await fetch(DATA[set], { method: 'HEAD' });
    const n = Number(res.headers.get('content-length'));
    if (n) $(`size-${set}`).textContent = `${mb(n)} to download`;
  } catch { /* sizes are a convenience */ }
}

async function load(set: DataSet) {
  if (busy) return;
  busy = true;
  document.querySelectorAll<HTMLButtonElement>('.choice').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.set === set)));
  timeline.replaceChildren();
  const t0 = performance.now();
  try {
    stage('WebAssembly', `Oxigraph ready in ${ms(await wasmReady)}`);
    const live = stage('Download', 'fetching…', 'run');
    let t = performance.now();
    const res = await fetch(DATA[set]);
    if (!res.ok || !res.body) throw new Error(`${DATA[set]} answered ${res.status}`);
    // The artifact host serves text only, so the gzip file is published as base64.
    const gz = Uint8Array.from(atob((await res.text()).replace(/\s+/g, '')), c => c.charCodeAt(0)).buffer;
    live.innerHTML = `<b>Download</b>${mb(gz.byteLength)} in ${ms(performance.now() - t)}`;
    live.className = '';

    t = performance.now();
    // A host may already have removed the gzip layer (Content-Encoding), so check the magic bytes.
    const head = new Uint8Array(gz, 0, 2);
    const text = head[0] === 0x1f && head[1] === 0x8b
      ? await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : new TextDecoder().decode(gz);
    stage('Decompress', `${mb(text.length)} N-Quads in ${ms(performance.now() - t)}`);

    t = performance.now();
    store?.free();
    store = new Store();
    store.load(text, { format: 'application/n-quads' });
    runner = new OxigraphRunner(store);
    stage('Load into store', `${store.size.toLocaleString('en-AU')} quads in ${ms(performance.now() - t)}`);

    t = performance.now();
    const quads = await loadScheme(runner, SCHEME);
    const vocab = buildVocab(quads, prefixesFor(SCHEME, quads), 'en', 'skos');
    const tree = buildTree(vocab, SCHEME);
    stage('wrybill queries', `${vocab.concepts.size.toLocaleString('en-AU')} concepts in ${ms(performance.now() - t)}`);

    t = performance.now();
    const canvas = document.createElement('wrybill-canvas') as HTMLElement & { tree: unknown; view: View };
    $('canvas-host').replaceChildren(canvas);
    canvas.view = 'nested';
    canvas.tree = tree;
    canvas.addEventListener('select', e => showRegion((e as CustomEvent<{ id: string }>).detail.id));
    await new Promise(requestAnimationFrame);
    stage('Draw canvas', ms(performance.now() - t));
    stage('Total', ms(performance.now() - t0), 'run');
    ($('run') as HTMLButtonElement).disabled = false;
  } catch (e) {
    stage('Failed', (e as Error).message, 'err');
  } finally {
    busy = false;
  }
}

// --- the selected region, by SPARQL --------------------------------------------------

function select(query: string): Row[] {
  const json = store!.query(query, { ...OPTIONS, results_format: 'application/sparql-results+json' }) as string;
  return (JSON.parse(json) as { results: { bindings: Row[] } }).results.bindings;
}

const short = (iri: string) => iri
  .replace('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'rdf:')
  .replace('http://www.w3.org/2000/01/rdf-schema#', 'rdfs:')
  .replace('http://www.w3.org/2004/02/skos/core#', 'skos:')
  .replace('http://www.opengis.net/ont/geosparql#', 'geo:')
  .replace('http://purl.org/dc/terms/', 'dcterms:')
  .replace('http://www.w3.org/ns/prov#', 'prov:')
  .replace('https://example.org/asgs/def#', 'asgs:')
  .replace('https://example.org/asgs/ed4/', ':');

function showRegion(iri: string) {
  if (!store || !iri.startsWith('https://example.org/asgs/ed4/')) return;
  const t = performance.now();
  const props = select(`SELECT ?p ?o WHERE { <${iri}> ?p ?o } ORDER BY ?p ?o`);
  const level = iri.split('/').at(-2);
  const kids = select(`PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    SELECT (COUNT(?k) AS ?n) WHERE { ?k geo:sfWithin <${iri}> }`);
  const prov = select(`PREFIX prov: <http://www.w3.org/ns/prov#> PREFIX asgs: <https://example.org/asgs/def#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    SELECT ?label ?started ?rows ?src ?srcSha ?outSha ?dec ?decLabel WHERE {
      GRAPH <https://example.org/asgs/ed4/graph/prov> {
        ?a asgs:job "${level}" ; rdfs:label ?label ; prov:startedAtTime ?started ; asgs:rows ?rows ;
           prov:used ?src ; prov:generated ?out .
        ?src asgs:sha256 ?srcSha . ?out asgs:sha256 ?outSha .
        OPTIONAL { ?a prov:wasInfluencedBy ?dec . ?dec rdfs:label ?decLabel }
      }
    }`);
  const took = performance.now() - t;
  const label = props.find(r => r.p?.value.endsWith('#label'))?.o?.value ?? iri;
  const p0 = prov[0];
  $('region').innerHTML = `
    <h2>${esc(label)}</h2>
    <div class="iri">${esc(iri)}</div>
    <div class="sub num">${Number(kids[0]?.n?.value ?? 0).toLocaleString('en-AU')} regions within · 3 queries in ${ms(took)}</div>
    <h3>Triples</h3>
    <dl class="kv">${props.map(r => `<dt>${esc(short(r.p!.value))}</dt><dd>${esc(r.o!.type === 'uri' ? short(r.o!.value) : JSON.stringify(r.o!.value))}</dd>`).join('')}</dl>
    ${p0 ? `<div class="prov"><h3>Where this level came from</h3>
      <div><code>${esc(p0.label!.value)}</code>, ${Number(p0.rows!.value).toLocaleString('en-AU')} rows, ${esc(p0.started!.value)}</div>
      <div class="iri">source ${esc(p0.src!.value.split('/').at(-1)!)} sha256 ${esc(p0.srcSha!.value.slice(0, 16))}…</div>
      <div class="iri">output sha256 ${esc(p0.outSha!.value.replace('sha256-', '').slice(0, 16))}…</div>
      <h3>pm decisions</h3>
      ${[...new Map(prov.filter(r => r.dec).map(r => [r.dec!.value, r.decLabel!.value])).entries()]
        .map(([d, l]) => `<div>${esc(l)}<div class="iri">${esc(d)}</div></div>`).join('')}
    </div>` : ''}`;
}

// --- the SPARQL tab ------------------------------------------------------------------

const P = `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX asgs: <https://example.org/asgs/def#>
`;
const EXAMPLES: [string, string][] = [
  ['Regions per level', `${P}SELECT ?class (COUNT(?r) AS ?regions)
WHERE { ?r a geo:Feature, ?class FILTER (STRSTARTS(STR(?class), STR(asgs:))) }
GROUP BY ?class ORDER BY ?regions`],
  ['Every region inside Tasmania, any level', `${P}SELECT ?region ?label WHERE {
  ?region geo:sfWithin+ <https://example.org/asgs/ed4/ste/6> ; rdfs:label ?label .
} LIMIT 200`],
  ['Largest SA2s by area', `${P}SELECT ?sa2 ?label ?area WHERE {
  ?sa2 a asgs:StatisticalArea2 ; rdfs:label ?label ; asgs:areaAlbersSqKm ?area .
} ORDER BY DESC(?area) LIMIT 20`],
  ['Regions changed since Edition 3', `${P}SELECT ?changeLabel ?class (COUNT(?r) AS ?regions) WHERE {
  ?r asgs:changeLabel ?changeLabel ; a ?class FILTER (STRSTARTS(STR(?class), STR(asgs:)))
} GROUP BY ?changeLabel ?class ORDER BY ?changeLabel ?class`],
  ['Find a region by name', `${P}SELECT ?region ?label ?class WHERE {
  ?region rdfs:label ?label ; a ?class .
  FILTER (CONTAINS(LCASE(?label), "perth") && STRSTARTS(STR(?class), STR(asgs:)))
}`],
  ['ETL runs and their sources', `${P}SELECT ?job ?rows ?source ?sha256 ?started WHERE {
  GRAPH <https://example.org/asgs/ed4/graph/prov> {
    ?a a prov:Activity ; asgs:job ?job ; asgs:rows ?rows ; prov:startedAtTime ?started ;
       prov:used ?source . ?source asgs:sha256 ?sha256 .
  }
} ORDER BY ?rows`],
  ['pm decisions behind each run', `${P}SELECT ?job ?decision ?title WHERE {
  GRAPH <https://example.org/asgs/ed4/graph/prov> {
    ?a asgs:job ?job ; prov:wasInfluencedBy ?decision . ?decision rdfs:label ?title .
  }
} ORDER BY ?job ?decision`],
];

const examples = $<HTMLSelectElement>('examples');
examples.innerHTML = EXAMPLES.map(([l], i) => `<option value="${i}">${esc(l)}</option>`).join('');
const area = $<HTMLTextAreaElement>('sparql');
area.value = EXAMPLES[0][1];
examples.onchange = () => { area.value = EXAMPLES[+examples.value][1]; };
($('run') as HTMLButtonElement).disabled = true;
$('run').onclick = () => {
  if (!store) return;
  const t = performance.now();
  try {
    const rows = select(area.value);
    const took = performance.now() - t;
    const vars = [...new Set(rows.flatMap(r => Object.keys(r)))];
    $('qtime').textContent = `${rows.length.toLocaleString('en-AU')} rows in ${ms(took)}`;
    $('results').innerHTML = rows.length
      ? `<table><thead><tr>${vars.map(v => `<th>${esc(v)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 1000).map(r =>
        `<tr>${vars.map(v => `<td>${r[v] ? esc(r[v]!.type === 'uri' ? short(r[v]!.value) : r[v]!.value) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : '<div class="empty">The query matched nothing.</div>';
  } catch (e) {
    $('qtime').textContent = '';
    $('results').innerHTML = `<div class="empty">The store refused the query: ${esc((e as Error).message)}</div>`;
  }
};

// --- tabs and start --------------------------------------------------------------------

$('tabs').onclick = e => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-tab]');
  if (!b) return;
  for (const t of ['canvas', 'query']) {
    $(t).hidden = t !== b.dataset.tab;
    $('tab-' + t).setAttribute('aria-selected', String(t === b.dataset.tab));
  }
};
document.querySelectorAll<HTMLButtonElement>('.choice').forEach(b => { b.onclick = () => load(b.dataset.set as DataSet); });
sizeOf('core'); sizeOf('full');
load('core');
