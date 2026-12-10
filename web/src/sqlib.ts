// Option C: the viewer reads through the sqlib HTTP API (dec-viewer-via-sqlib-http).
// Every read is POST /execute of a saved query by its id; sqlib runs it on the
// Fuseki backend. wrybill draws the hierarchy through a Runner that does the same
// with wrybill's own named queries, which deploy/bootstrap-sqlib.mjs stores.
import '@wrybill/canvas';
import { Parser, type Quad } from 'n3';
import {
  buildTree, buildVocab, loadScheme, prefixesFor,
  type Parameters, type QueryName, type Row, type Runner, type View,
} from '@wrybill/core';

const SCHEME = 'https://example.org/asgs/ed4/scheme';
const BACKEND = 'urn:asgs-rdf:backend:fuseki';
const queryId = (name: string) => `urn:asgs-rdf:query:${name}`;
const LEVELS: Record<string, [string, string]> = {
  Australia: ['AUS', 'aus'], State: ['STE', 'ste'], GreaterCapitalCityStatisticalArea: ['GCCSA', 'gccsa'],
  StatisticalArea4: ['SA4', 'sa4'], StatisticalArea3: ['SA3', 'sa3'], StatisticalArea2: ['SA2', 'sa2'], StatisticalArea1: ['SA1', 'sa1'],
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ms = (n: number) => n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`;
const level = (cls?: string) => LEVELS[(cls ?? '').split('#')[1] ?? ''] ?? ['?', ''];

// --- the sqlib client ------------------------------------------------------------------

let api = '';
type Json = { head: { vars: string[] }; results: { bindings: Row[] } };
type Args = Record<string, { type: 'uri' | 'literal'; value: string }>;

/** wrybill's table arguments as sqlib's: one SPARQL Results JSON document per table. */
function sqlibArguments(params?: Parameters) {
  return (params?.tables ?? []).map(t => ({
    head: { vars: t.vars },
    results: {
      bindings: t.rows.map(r => Object.fromEntries(Object.entries(r).filter(([, v]) => v).map(([k, v]) => [k,
        v!.type === 'uri' ? { type: 'uri', value: v!.value }
          : { type: 'literal', value: v!.value, ...(v!.lang ? { 'xml:lang': v!.lang } : {}), ...(v!.datatype ? { datatype: v!.datatype } : {}) }]))),
    },
  }));
}
const named = (o?: Record<string, number>) => Object.entries(o ?? {}).map(([name, value]) => ({ name, value }));

async function post(path: string, body: unknown, accept: string, label: string, argsNote: string) {
  const t = performance.now();
  const res = await fetch(api + path, {
    method: 'POST', headers: { 'content-type': 'application/json', accept }, body: JSON.stringify(body),
  });
  const text = await res.text();
  const took = performance.now() - t;
  if (!res.ok) { log(label, argsNote, 'error', took, ''); throw new Error(`${label}: sqlib answered ${res.status}: ${text.slice(0, 200)}`); }
  const db = res.headers.get('server-timing')?.match(/db;dur=([\d.]+)/)?.[1];
  return { text, took, db: db ? `${Math.round(+db)} ms` : '' };
}

/** Run a saved query by name, with rows of arguments, as SELECT. */
async function run(name: string, args: Args[] = [], limits: Record<string, number> = {}, offsets: Record<string, number> = {}): Promise<{ rows: Row[]; took: number }> {
  const body = {
    targetId: queryId(name),
    arguments: args.length ? [{ head: { vars: Object.keys(args[0]) }, results: { bindings: args } }] : [],
    limits: named(limits),
    offsets: named(offsets),
  };
  const note = args.map(a => Object.values(a).map(v => v.value.replace('https://example.org/asgs/ed4/', ':')).join(' ')).join(', ');
  const { text, took, db } = await post('/execute', body, 'application/sparql-results+json', name, note);
  const rows = (JSON.parse(text) as Json).results.bindings;
  log(name, note, String(rows.length), took, db);
  return { rows, took };
}

class SqlibRunner implements Runner {
  async select(name: QueryName, params?: Parameters): Promise<Row[]> {
    const body = { targetId: queryId(name), arguments: sqlibArguments(params), limits: named(params?.limits), offsets: named(params?.offsets) };
    const { text, took, db } = await post('/execute', body, 'application/sparql-results+json', name, '');
    const rows = (JSON.parse(text) as Json).results.bindings;
    log(name, '', String(rows.length), took, db);
    return rows;
  }
  async construct(name: QueryName, params?: Parameters): Promise<Quad[]> {
    const body = { targetId: queryId(name), arguments: sqlibArguments(params), limits: named(params?.limits), offsets: named(params?.offsets) };
    const note = params?.offsets ? `offset ${Object.values(params.offsets)[0]}` : '';
    const { text, took, db } = await post('/execute', body, 'application/n-triples', name, note);
    const quads = new Parser({ format: 'N-Triples' }).parse(text);
    log(name, note, `${quads.length} triples`, took, db);
    return quads;
  }
  // Ad-hoc text goes to the backend through sqlib's /sparql route; the viewer does not use it.
  async selectText(query: string): Promise<Row[]> {
    const { text } = await post('/sparql', { backendId: BACKEND, query }, 'application/sparql-results+json', 'ad hoc', '');
    return (JSON.parse(text) as Json).results.bindings;
  }
  async constructText(query: string): Promise<Quad[]> {
    const { text } = await post('/sparql', { backendId: BACKEND, query }, 'application/n-triples', 'ad hoc', '');
    return new Parser({ format: 'N-Triples' }).parse(text);
  }
}

function log(name: string, args: string, rows: string, took: number, db: string) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${esc(name)}</td><td>${esc(args)}</td><td class="num">${esc(rows)}</td><td class="num">${ms(took)}</td><td class="num">${esc(db)}</td>`;
  $('logrows').prepend(tr);
}

// --- connect ---------------------------------------------------------------------------

const input = $<HTMLInputElement>('api');
try { input.value = localStorage.getItem('asgs-sqlib-api') ?? 'http://127.0.0.1:3025'; } catch { input.value = 'http://127.0.0.1:3025'; }

$('connect').addEventListener('submit', async e => {
  e.preventDefault();
  api = input.value.trim().replace(/\/$/, '');
  try { localStorage.setItem('asgs-sqlib-api', api); } catch { /* a convenience */ }
  $('health').textContent = 'Connecting…';
  try {
    const t = performance.now();
    const { rows } = await run('asgs-level-counts');
    const total = rows.reduce((n, r) => n + Number(r.regions?.value ?? 0), 0);
    $('health').textContent = `Connected. ${total.toLocaleString('en-AU')} regions, counted in ${ms(performance.now() - t)}.`;
    $<HTMLInputElement>('q').disabled = false;
    $('hits').innerHTML = '<div class="empty">Type a name or a code.</div>';
    canvasDrawn = false;
    if (!$('canvas').hidden) drawCanvas();
  } catch (err) {
    $('health').textContent = `Could not reach sqlib at ${api}. Check the URL, and that sqlib allows this page (SQLIB_CORS_ORIGINS). ${(err as Error).message}`;
  }
});

// --- search ----------------------------------------------------------------------------

let searchSeq = 0;
$('q').addEventListener('input', async () => {
  const raw = $<HTMLInputElement>('q').value.trim();
  const seq = ++searchSeq;
  if (!raw) { $('hits').innerHTML = ''; $('qinfo').textContent = ''; return; }
  // Each word as a prefix, all words required; Lucene's special characters are escaped.
  const q = raw.split(/\s+/).map(w => '+' + w.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, '\\$&') + '*').join(' ');
  try {
    const { rows, took } = await run('asgs-search', [{ q: { type: 'literal', value: q } }], { 1: 50 });
    if (seq !== searchSeq) return;
    $('qinfo').textContent = `${rows.length} matches for ${q} in ${ms(took)}`;
    $('hits').innerHTML = rows.length ? rows.map(r => `<button class="hit" data-go="${esc(r.region!.value)}">
      <span class="lv">${level(r.class?.value)[0]}</span><span class="nm">${esc(r.label!.value)}</span><span class="cd">${esc(r.code!.value)}</span></button>`).join('')
      : '<div class="empty">No region matches.</div>';
  } catch (e) { $('qinfo').textContent = (e as Error).message; }
});

// --- one region ------------------------------------------------------------------------

const short = (iri: string) => iri
  .replace('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'rdf:').replace('http://www.w3.org/2000/01/rdf-schema#', 'rdfs:')
  .replace('http://www.w3.org/2004/02/skos/core#', 'skos:').replace('http://www.opengis.net/ont/geosparql#', 'geo:')
  .replace('http://purl.org/dc/terms/', 'dcterms:').replace('http://www.w3.org/ns/prov#', 'prov:')
  .replace('https://example.org/asgs/def#', 'asgs:').replace('https://example.org/asgs/ed4/', ':');

async function showRegion(iri: string) {
  const arg = [{ region: { type: 'uri' as const, value: iri } }];
  $('region').innerHTML = '<div class="empty">Loading…</div>';
  const t0 = performance.now();
  const [props, ancestors, count, children] = await Promise.all([
    run('asgs-region', arg), run('asgs-ancestors', arg), run('asgs-child-count', arg), run('asgs-children', arg, { 1: 200 }, { 2: 0 }),
  ]);
  const cls = props.rows.find(r => r.p!.value.endsWith('#type') && r.o!.value.startsWith('https://example.org/asgs/def#'))?.o?.value;
  const [abbr, job] = level(cls);
  const prov = await run('asgs-provenance', [{ job: { type: 'literal', value: job } }]);
  const took = performance.now() - t0;
  const label = props.rows.find(r => r.p!.value.endsWith('#label'))?.o?.value ?? iri;
  const n = Number(count.rows[0]?.children?.value ?? 0);
  const p0 = prov.rows[0];
  const decisions = [...new Map(prov.rows.filter(r => r.decision).map(r => [r.decision!.value, r.decisionLabel!.value])).entries()];
  $('region').innerHTML = `<div class="crumbs">${ancestors.rows.map(a => `<button class="link" data-go="${esc(a.ancestor!.value)}">${esc(a.label!.value)}</button><span aria-hidden="true">›</span>`).join('')}<span>${esc(label)}</span></div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="lv">${abbr}</span><h2>${esc(label)}</h2></div>
    <div class="iri">${esc(iri)}</div>
    <div class="qt">5 sqlib queries, ${ms(took)} in all</div>
    <h3>Triples</h3>
    <dl class="kv">${props.rows.map(r => `<dt>${esc(short(r.p!.value))}</dt><dd>${r.o!.type === 'uri' && r.o!.value.startsWith('https://example.org/asgs/ed4/') ? `<button class="link" data-go="${esc(r.o!.value)}">${esc(short(r.o!.value))}</button>` : esc(r.o!.type === 'uri' ? short(r.o!.value) : JSON.stringify(r.o!.value))}</dd>`).join('')}</dl>
    ${n ? `<h3>Regions within (${n.toLocaleString('en-AU')})</h3><div class="kids">${children.rows.map(c => `<button class="chip" data-go="${esc(c.child!.value)}">${esc(c.label!.value)}</button>`).join('')}${n > 200 ? `<span class="sub">and ${(n - 200).toLocaleString('en-AU')} more</span>` : ''}</div>` : ''}
    ${p0 ? `<div class="prov"><h3>Where this level came from</h3>
      <div><code>${esc(p0.label!.value)}</code>, ${Number(p0.rows!.value).toLocaleString('en-AU')} rows, ${esc(p0.started!.value)}</div>
      <div class="iri">source <a href="${esc(p0.sourceUrl!.value)}" target="_blank" rel="noopener">${esc(p0.source!.value.split('/').at(-1)!)}</a> sha256 ${esc(p0.sourceSha!.value.slice(0, 16))}…</div>
      <div class="iri">output sha256 ${esc(p0.outputSha!.value.replace('sha256-', '').slice(0, 16))}…${p0.tool ? ` · sqlib <a href="${esc(p0.tool.value)}" target="_blank" rel="noopener">${esc(p0.tool.value.split('/').at(-1)!.slice(0, 10))}</a>` : ''}</div>
      <h3>pm decisions</h3>${decisions.map(([d, l]) => `<div>${esc(l)}<div class="iri">${esc(d)}</div></div>`).join('')}
    </div>` : ''}`;
}

document.addEventListener('click', e => {
  const go = (e.target as Element).closest<HTMLElement>('[data-go]')?.dataset.go;
  if (go) { showTab('browse'); showRegion(go); }
});

// --- canvas ----------------------------------------------------------------------------

let canvasDrawn = false;
async function drawCanvas() {
  if (canvasDrawn || !api) return;
  canvasDrawn = true;
  $('canvas-host').innerHTML = '<div class="empty">Loading the scheme through sqlib…</div>';
  const t = performance.now();
  const quads = await loadScheme(new SqlibRunner(), SCHEME);
  const vocab = buildVocab(quads, prefixesFor(SCHEME, quads), 'en', 'skos');
  const tree = buildTree(vocab, SCHEME);
  const loaded = performance.now() - t;
  const canvas = document.createElement('wrybill-canvas') as HTMLElement & { tree: unknown; view: View };
  $('canvas-host').replaceChildren(canvas);
  canvas.view = 'nested';
  canvas.tree = tree;
  canvas.addEventListener('select', e => { const id = (e as CustomEvent<{ id: string }>).detail.id; if (id.startsWith('https://example.org/asgs/ed4/')) { showTab('browse'); showRegion(id); } });
  $('canvas-note').textContent = `wrybill loaded ${vocab.concepts.size.toLocaleString('en-AU')} concepts with its own queries through sqlib in ${ms(loaded)}. Select a card to open the region.`;
}

// --- tabs ------------------------------------------------------------------------------

function showTab(t: string) {
  for (const x of ['browse', 'canvas', 'log']) {
    $(x).hidden = x !== t;
    $('tab-' + x).setAttribute('aria-selected', String(x === t));
  }
  if (t === 'canvas') drawCanvas();
}
$('tabs').onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-tab]'); if (b) showTab(b.dataset.tab!); };
