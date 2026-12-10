// The wrybill canvas for the Area Brief's data sources screen (decision
// data-sources-dcat-file-on-wrybill-canvas). `vite build --mode catalog` writes it as an ES module
// to pattern/stacks/web/src/vendor/wrybill-canvas/, which the page imports when the screen opens.
//
// The catalogue is a DCAT file: each dcat:theme in its skos:ConceptScheme is a container, and each
// dcat:Dataset a card under its theme, with rows for its publisher, licence, download size and
// what the demo holds of it. No query runs on the file; n3 parses it and the tree is built here.
import '@wrybill/canvas';
import { buildTree, type CardRow, type ExprPart, type Concept, type Tree, type View, type Vocab } from '@wrybill/core';
import { parseQuads } from '@wrybill/core/n3';

const DCAT = 'http://www.w3.org/ns/dcat#';
const DCT = 'http://purl.org/dc/terms/';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const IN_DEMO = 'https://example.org/asgs/catalog/def#inDemo';

/** An RDF term in the shape of SPARQL results JSON, as the page's resource view takes it. */
export type Term = { type: 'uri' | 'literal' | 'bnode'; value: string; datatype?: string; 'xml:lang'?: string };

export interface Catalog {
  tree: Tree;
  /** Each subject's (p, o) rows. */
  describe(iri: string): { p: Term; o: Term }[];
  /** Names from the file: skos:prefLabel, rdfs:label, dcterms:title. */
  labels: Map<string, string>;
}

/** An etl run that read one of the catalogue's downloads, from the KG (stored query source-runs). */
export interface SourceRun { source: string; run: string; job?: string }

export type CanvasElement = HTMLElement & { tree: Tree; view: View; select?: (id: string) => void };

/** A byte count as the screen shows it: 912 MB, 1.7 GB, 630 KB. */
export function bytes(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toPrecision(2)} ${u[i]}`;
}

/** The file as a tree; `runs` adds a last row to each card, naming the etl jobs that read its downloads. */
export function readCatalog(turtle: string, base: string, runs: SourceRun[] = []): Catalog {
  const quads = parseQuads(turtle, base);
  const bySubject = new Map<string, { p: Term; o: Term }[]>();
  for (const q of quads) {
    const o = q.object as { termType: string; value: string; datatype?: { value: string }; language?: string };
    const term: Term = o.termType === 'NamedNode' ? { type: 'uri', value: o.value }
      : o.termType === 'BlankNode' ? { type: 'bnode', value: o.value }
      : { type: 'literal', value: o.value, ...(o.language ? { 'xml:lang': o.language } : o.datatype ? { datatype: o.datatype.value } : {}) };
    const rows = bySubject.get(q.subject.value) ?? [];
    rows.push({ p: { type: 'uri', value: q.predicate.value }, o: term });
    bySubject.set(q.subject.value, rows);
  }
  const all = (s: string, p: string) => (bySubject.get(s) ?? []).filter((r) => r.p.value === p).map((r) => r.o.value);
  const one = (s: string, p: string) => all(s, p)[0];

  const labels = new Map<string, string>();
  for (const s of bySubject.keys()) {
    const l = one(s, SKOS + 'prefLabel') ?? one(s, RDFS_LABEL) ?? one(s, DCT + 'title');
    if (l) labels.set(s, l);
  }

  const scheme = [...bySubject.keys()].find((s) => all(s, RDF_TYPE).includes(SKOS + 'ConceptScheme'))!;
  const concept = (iri: string, c: Partial<Concept>): Concept =>
    ({ iri, label: labels.get(iri) ?? iri, altLabels: [], broader: [], narrower: [], related: [], schemes: [scheme], ...c });
  const concepts = new Map<string, Concept>();
  const themes = all(scheme, SKOS + 'hasTopConcept');
  for (const t of themes) concepts.set(t, concept(t, { notation: one(t, SKOS + 'notation') }));
  const datasets = [...bySubject.keys()].filter((s) => all(s, RDF_TYPE).includes(DCAT + 'Dataset'));
  for (const d of datasets) {
    const theme = one(d, DCAT + 'theme');
    concepts.set(d, concept(d, { broader: theme ? [theme] : [], definition: one(d, DCT + 'description') }));
    if (theme) concepts.get(theme)?.narrower.push(d);
  }
  const vocab: Vocab = {
    schemes: [{ iri: scheme, label: labels.get(scheme) ?? scheme, topConcepts: themes }],
    concepts, prefixes: {}, languages: ['en'], quads,
  };
  const tree = buildTree(vocab, scheme, { order: 'notation' });
  tree.nodes.get(tree.root)!.sub = `${datasets.length} datasets`;

  const row = (head: string, value: string | undefined): CardRow[] =>
    value ? [{ kind: 'restriction', head: { text: head }, tail: [{ text: value }] }] : [];
  for (const d of datasets) {
    const n = tree.nodes.get(d);
    if (!n) continue;
    const size = all(d, DCAT + 'distribution').reduce((sum, x) => sum + Number(one(x, DCAT + 'byteSize') ?? 0), 0);
    const name = (p: string) => { const v = one(d, p); return v ? labels.get(v) ?? v : undefined; };
    n.sub = '';
    n.rows = [
      ...row('Publisher', name(DCT + 'publisher')),
      ...row('Licence', name(DCT + 'license')),
      ...row('Download', size ? bytes(size) : undefined),
      ...row('In the demo', one(d, IN_DEMO)),
    ];
    // One link per job, to its latest run, after the facts from the file.
    const sources = new Set(all(d, DCAT + 'distribution'));
    const byJob = new Map<string, string>();
    for (const r of runs) if (sources.has(r.source)) byJob.set(r.job ?? r.run, r.run);
    if (byJob.size) {
      const parts: ExprPart[] = [];
      for (const [job, run] of byJob) parts.push(...(parts.length ? [{ text: ',', punct: true }] : []), { text: job, iri: run });
      n.rows.push({ kind: 'individual', head: { text: 'Processed by' }, tail: parts });
    }
  }
  return { tree, labels, describe: (iri) => bySubject.get(iri) ?? [] };
}

/** Puts a <wrybill-canvas> drawing the catalogue in `host`, nested, fully open. */
export function mount(host: HTMLElement, catalog: Catalog, onSelect: (iri: string) => void): CanvasElement {
  const canvas = document.createElement('wrybill-canvas') as CanvasElement & { expanded: string[] };
  host.replaceChildren(canvas);
  canvas.view = 'nested';
  canvas.tree = catalog.tree;
  // The nested layout draws no lines, so the legend of line kinds is hidden.
  const legend = canvas.shadowRoot?.querySelector<HTMLElement>('.legend');
  if (legend) legend.style.display = 'none';
  canvas.expanded = [...catalog.tree.nodes.keys()];
  canvas.addEventListener('select', (e) => onSelect((e as CustomEvent<{ id: string }>).detail.id));
  return canvas;
}
