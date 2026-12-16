// The KG calls of the Area Brief, over the sqlib tools of pattern/kg. The stored queries take each
// luc:query and luc:facet argument as a value: this client builds the Lucene query string and the
// CQL2-JSON filter, and the query texts stay fixed.
import type { Term } from "./wrybill/resource.ts";
import { IdSet } from "../../../web/src/id-set.ts";
import { featureFromRows } from "../../../web/src/sqlib-client.ts";
import { Labels } from "./labels.ts";
import type { BBox, CellCount, FacetValue, FeatureDetail } from "../../../web/src/search-client.ts";

export interface BriefFilter {
  /** As typed. Text with a letter is a name search; digits only is an exact code match. */
  text: string;
  /** Layers ticked in the type facet; empty means all. */
  layers: string[];
  changeLabel: string[];
  /** km²: [min, max), either may be null. */
  area: [number | null, number | null] | null;
  /** Area IRIs the features lie in (named area scope). */
  ancestor: string[];
  /** Box the features intersect (map view or drawn area). */
  bbox: BBox | null;
  /** A CQL2-JSON expression over the region fields of the reference index, AND-ed with the rest (advanced search). */
  cql?: string;
  /** Lucene clauses for luc:query's query slot, AND-ed with the text (advanced search). */
  query?: string;
  /** State IRIs the features lie in (the State facet; any of them). */
  states?: string[];
}

export interface BriefHit {
  iri: string;
  layer: string;
  /** -1 for a suburb or council (layers sal and lga), which have no fid. */
  fid: number;
  code: string;
  label: string;
}

type Row = Record<string, string>;

export interface ArticleHit { iri: string; title: string; url: string; chars: number }
/** One text item: a Wikipedia article, a heritage place or a disaster event (documents-item). */
export interface ArticleDetail {
  iri: string; type: string; title: string; url: string; revision: string; license: string; modified: string;
  abstract: string; chars: number; source: string; matchedBy: string;
  /** Place and event attributes, by documents-item key (notes, vhrNumber, startDate, linkedBy and others). */
  attrs: Record<string, string>;
  regions: { iri: string; kind: string; label: string }[];
  sa2: { iri: string; fid: number; label: string }[];
  /** Heritage place terms: theme, category, architect, municipality. */
  terms: Record<string, string[]>;
  /** Disaster event impacts: measure and amount. */
  impacts: { measure: string; amount: number }[];
}
/** A G-NAF principal address in a list (addresses-query). */
export interface AddressHit { iri: string; fid: number; label: string; mb: string }
/** Where an address search looks: the areas of one layer that hold the Mesh Block, or a box. */
export interface AddressScope { layer?: string; iris?: string[]; bbox?: BBox | null }
/** One address (the address query): its point and the areas that hold its Mesh Block. */
export interface AddressDetail {
  iri: string; label: string; fid: number; point: [number, number] | null; mb: string;
  areas: { iri: string; label: string; within: "broader" | "sfWithin" }[];
}

/** Area IRIs at one level; an article matches if its region overlaps one of them. */
export interface ArticleScope { level: "ste" | "sa4" | "sa3" | "sa2"; iris: string[] }

const F = "urn:jena:lucene:field#";
/** Name, name prefixes and code prefixes: what a region search matches. */
const FEATURE_FIELDS = JSON.stringify([`${F}label`, `${F}labelPrefix`, `${F}codePrefix`]);
/** Text search matches the catch-all docAll field (decision search-doc-all-field), so words AND-ed
 *  across title, summary and body match one field; the ranked query adds the per-field clauses as
 *  score, title ×3. Written with AND and OR only: the fork's parser default operator would make a bare
 *  clause required. */
const DOC_FIELDS = JSON.stringify([`${F}docAll`]);
const rankedDocQuery = (q: string) => `docAll:(${q}) AND (docTitle:(${q})^3 OR docAbstract:(${q}) OR docBody:(${q}) OR docAll:(${q}))`;
type Cql = Record<string, unknown>;
const prop = (field: string) => ({ property: F + field });
const eqOrIn = (field: string, values: (string | number)[]): Cql =>
  values.length === 1 ? { op: "=", args: [prop(field), values[0]] } : { op: "in", args: [prop(field), values] };
const and = (xs: (Cql | null | undefined)[]): string => {
  const parts = xs.filter((x): x is Cql => !!x);
  return parts.length ? JSON.stringify(parts.length === 1 ? parts[0] : { op: "and", args: parts }) : "";
};
const parsed = (s?: string): Cql | null => (s ? (JSON.parse(s) as Cql) : null);
const isCode = (t: string) => /^\d+$/.test(t.trim());
const ADDRESS_FIELDS = JSON.stringify([`${F}addrLabel`]);
/** The instance index field that holds the areas of a layer. */
const ADDRESS_AREA: Record<string, string> = {
  ste: "addrSte", sa4: "addrSa4", sa3: "addrSa3", sa2: "addrSa2", sa1: "addrSa1", sal: "addrSal", lga: "addrLga", mb: "addrMb",
};
/** The text item classes. Text items share the instance index with addresses, so a text search with no
 *  type filters docType to these (pattern/kg/API.md, "Indexes"). */
export const TEXT_TYPES = [
  "https://example.org/asgs/text/def#WikipediaArticle", "https://example.org/asgs/places/def#HeritagePlace", "https://example.org/asgs/places/def#DisasterEvent",
];
const ADDRESS_TYPE = "https://example.org/asgs/gnaf/def#Address";
const CLASSIFICATION_ITEM = "https://example.org/asgs/stat/def#ClassificationItem";
const bboxArg = (b: BBox) => ({ bbox: [b.xmin, b.ymin, b.xmax, b.ymax].map((v) => Number(v.toFixed(6))) });

/** A word as a Lucene prefix; the last word, when it is four letters or more, also as a fuzzy term
 *  one edit away, so a misspelt name still matches (package dr-search-to-study-area, S4); a number
 *  also whole, boosted. */
function wordTerm(w: string, last: boolean): string {
  const e = w.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, "\\$&");
  if (last && /^\p{L}{4,}$/u.test(w)) return `(${e}* OR ${e}~1)`;
  // A number scores higher whole than as a prefix, so "10 smith" ranks number 10 above 100.
  return /^\d+$/.test(w) ? `(${e}^4 OR ${e}*)` : `${e}*`;
}

/** Lucene text: each word a prefix (names), the last one also fuzzy; a code is matched whole. */
export function queryText(text: string): string {
  const t = text.trim();
  if (!t) return "*";
  if (isCode(t)) return t;
  const words = t.split(/[\s\-]+/).filter(Boolean);
  return words.map((w, i) => wordTerm(w, i === words.length - 1)).join(" AND ");
}

/** Lucene text for articles: words as typed, the last one a prefix while typing; a quoted phrase as is. */
export function articleQuery(text: string): string {
  const t = text.trim();
  if (!t || isCode(t)) return "*";
  const e = t.replace(/[+\-&|!(){}[\]^~*?:\\/]/g, "\\$&");
  return /["\s]$/.test(e) || !/\w$/.test(e) ? e : `${e}*`;
}

const DCT = "http://purl.org/dc/terms/", SDO = "http://schema.org/", PLC = "https://example.org/asgs/places/def#";
const TXT = "https://example.org/asgs/text/def#", ASGS = "https://example.org/asgs/def#";
/** documents-item's predicates, by the attribute each one fills. */
const ITEM_ATTR: Record<string, string> = {
  "http://www.w3.org/1999/02/22-rdf-syntax-ns#type": "type", [DCT + "title"]: "title", [SDO + "url"]: "url",
  "http://www.w3.org/ns/prov#wasDerivedFrom": "revision", [DCT + "license"]: "license", [SDO + "dateModified"]: "modified",
  [DCT + "abstract"]: "abstract", [DCT + "description"]: "abstract", [TXT + "characters"]: "chars", [DCT + "source"]: "source",
  [TXT + "matchedBy"]: "matchedBy", [PLC + "historicalNotes"]: "notes", [PLC + "vhrNumber"]: "vhrNumber", [SDO + "address"]: "address",
  [PLC + "status"]: "status", [PLC + "registeredOn"]: "registeredOn", [PLC + "eventType"]: "eventType", [SDO + "startDate"]: "startDate",
  [SDO + "endDate"]: "endDate", [PLC + "linkedBy"]: "linkedBy",
  [PLC + "theme"]: "theme", [PLC + "category"]: "category", [PLC + "architect"]: "architect", [PLC + "municipality"]: "municipality",
};
const ITEM_TERMS = new Set(["theme", "category", "architect", "municipality"]);
const REGION_KIND: Record<string, string> = {
  [ASGS + "SuburbAndLocality"]: "sal", [ASGS + "LocalGovernmentArea"]: "lga", [ASGS + "MeshBlock"]: "mb", [ASGS + "State"]: "ste",
};

export class Kg {
  /** Last calls: tool, ms and bytes, for the strip's tooltip and the measurement. */
  readonly calls: { tool: string; ms: number; bytes: number; params: Record<string, string | string[]>; at: number }[] = [];
  /** Names of IRIs: the label cache, then the labels query. */
  readonly names = new Labels((iris) => this.rows("labels", { iri: iris }));
  /** A CQL2-JSON expression over the instance index's text fields, AND-ed into every text search (advanced search). */
  docFilter = "";
  /** State IRIs the text items' regions lie in (the State facet; any of them). */
  docStates: string[] = [];
  private prov?: Promise<Record<string, Row[]>>;

  constructor(private base: string, private provUrl: string, private library = "asgs-pattern") {}

  toolUrl(tool: string, params: Record<string, string | string[]>): string {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
    return `${this.base.replace(/\/$/, "")}/tools/${this.library}/${tool}?${q}`;
  }

  /** The luc:query values of a region filter: fields, the query string and the CQL2-JSON filter. */
  private params(f: BriefFilter, extra: Record<string, string> = {}): Record<string, string> {
    const qt = queryText(f.text);
    const query = !f.query ? qt : qt === "*" ? f.query : `(${qt}) AND ${f.query}`;
    const filter = and([
      f.layers.length ? eqOrIn("layer", f.layers) : null,
      f.changeLabel.length ? eqOrIn("changeLabel", f.changeLabel) : null,
      f.ancestor.length ? eqOrIn("ancestor", f.ancestor) : null,
      f.states?.length ? eqOrIn("ancSte", f.states) : null,
      f.area?.[0] != null ? { op: ">=", args: [prop("area"), f.area[0]] } : null,
      f.area?.[1] != null ? { op: "<", args: [prop("area"), f.area[1]] } : null,
      f.bbox ? { op: "s_intersects", args: [prop("location"), { bbox: [f.bbox.xmin, f.bbox.ymin, f.bbox.xmax, f.bbox.ymax].map((v) => Number(v.toFixed(6))) }] } : null,
      parsed(f.cql),
    ]);
    return { fields: FEATURE_FIELDS, query, ...(filter ? { filter } : {}), ...extra };
  }

  /** The luc:query values of a text search: the area scope, the item type and the advanced filter. */
  private docParams(text: string, scope: ArticleScope | null, type?: string, boost = false): Record<string, string> {
    // With no words, "docAll:*" in place of the match-all "*": the same text items, and a facet over
    // it costs what they hold, not what the index holds (pattern/bench/layout/README.md, "Empty text").
    const q = articleQuery(text);
    const field = { ste: "docSte", sa4: "docSa4", sa3: "docSa3", sa2: "docSa2" } as const;
    const filter = and([scope ? eqOrIn(field[scope.level], scope.iris) : null, eqOrIn("docType", type ? [type] : TEXT_TYPES),
      this.docStates.length ? eqOrIn("docSte", this.docStates) : null, parsed(this.docFilter)]);
    return { fields: DOC_FIELDS, query: q === "*" ? "docAll:*" : boost ? rankedDocQuery(q) : q, ...(filter ? { filter } : {}) };
  }

  /** format null leaves the tool's own format, such as Turtle for a CONSTRUCT. */
  private async call(tool: string, params: Record<string, string | string[]>, format: "json" | "tsv" | null, signal?: AbortSignal): Promise<string> {
    const t0 = performance.now();
    const res = await fetch(this.toolUrl(tool, format ? { ...params, f: format } : params), { signal });
    const body = await res.text();
    this.calls.push({ tool, ms: performance.now() - t0, bytes: body.length, params, at: Date.now() });
    if (this.calls.length > 400) this.calls.splice(0, 200);
    if (!res.ok) throw new Error(`${tool}: ${res.status} ${body.slice(0, 200)}`);
    return body;
  }

  private async rows(tool: string, params: Record<string, string | string[]>, signal?: AbortSignal): Promise<Row[]> {
    const j = JSON.parse(await this.call(tool, params, "json", signal)) as { results: { bindings: Record<string, { value: string }>[] } };
    return j.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
  }

  /** The total and the IRIs of the first page, with no names: a step that only needs the IRIs. */
  async iris(f: BriefFilter, size: number, signal?: AbortSignal): Promise<{ total: number; iris: string[] }> {
    const rows = await this.rows("features-query", this.params(f, { limit: String(size), after: "*" }), signal);
    return { total: rows.length ? Number(rows[0].total) : 0, iris: rows.filter((r) => r.iri).map((r) => r.iri) };
  }

  async search(f: BriefFilter, size: number, after?: string | null, signal?: AbortSignal): Promise<{ total: number; hits: BriefHit[]; next: string | null }> {
    const rows = await this.rows("features-query", this.params(f, { limit: String(size), after: after || "*" }), signal);
    const names = await this.names.many(rows.filter((r) => r.iri).map((r) => r.iri));
    let hits = rows.filter((r) => r.iri).map((r) => ({ iri: r.iri, layer: r.layer_ ?? r.layer, fid: r.fid == null ? -1 : Number(r.fid), code: r.code, label: names.get(r.iri) || r.code }));
    let total = rows.length ? Number(rows[0].total) : 0;
    if (isCode(f.text)) {
      // The code field holds code prefixes; keep the exact code only.
      hits = hits.filter((h) => h.code === f.text.trim());
      total = hits.length;
      return { total, hits, next: null };
    }
    return { total, hits, next: hits.length >= size ? rows.at(-1)?.cursor ?? null : null };
  }

  async count(f: BriefFilter, signal?: AbortSignal): Promise<number> {
    if (isCode(f.text)) return (await this.search(f, 20, null, signal)).total;
    return (await this.search(f, 1, null, signal)).total;
  }

  /** Facet name (layer, entityType, changeLabel, ancSa4, ...) to values with counts, sideways. */
  async facets(f: BriefFilter, ancestorLevel = "sa4", signal?: AbortSignal): Promise<Record<string, FacetValue[]>> {
    const anc = `anc${ancestorLevel[0].toUpperCase()}${ancestorLevel.slice(1)}`;
    const facets = JSON.stringify(["layer", "entityType", "changeLabel", anc].map((x) => F + x));
    const rows = await this.rows("facet", this.params(f, { index: "reference", facets }), signal);
    const out: Record<string, FacetValue[]> = {};
    for (const r of rows) {
      const name = r.field.replace(/^.*#/, "");
      const value = r.value ?? `${r.low ?? ""}..${r.high ?? ""}`;
      (out[name] ??= []).push({ value, count: Number(r.count), label: r.label });
    }
    return out;
  }

  async viewportFids(f: BriefFilter, layer: string, budget: number, signal?: AbortSignal): Promise<IdSet> {
    const tsv = await this.call("features-fids", this.params({ ...f, layers: [layer] }, { limit: String(budget) }), "tsv", signal);
    return IdSet.fromTsv(tsv);
  }

  /** Features of one layer per area at a coarser level (drill-down counts on that level's ancestor field). */
  async areaCounts(f: BriefFilter, layer: string, level: string, signal?: AbortSignal): Promise<{ area: string; count: number }[]> {
    const anc = `anc${level[0].toUpperCase()}${level.slice(1)}`;
    const rows = await this.rows("features-facet-drilldown", this.params({ ...f, layers: [layer] }, { facets: JSON.stringify([F + anc]) }), signal);
    return rows.map((r) => ({ area: r.value, count: Number(r.count) }));
  }

  private fidMaps: Record<string, Promise<Map<string, number>>> = {};
  /** IRI to fid for every feature of a level (SA2 and coarser: at most 2,473), fetched once. */
  levelFids(level: string): Promise<Map<string, number>> {
    return (this.fidMaps[level] ??= this.rows("features-query", { filter: and([eqOrIn("layer", [level])]), limit: "5000", after: "*" })
      .then((rows) => new Map(rows.filter((r) => r.fid != null).map((r) => [r.iri, Number(r.fid)]))));
  }

  async cellCounts(f: BriefFilter, layer: string, res: number, signal?: AbortSignal): Promise<CellCount[]> {
    const rows = await this.rows("features-facet-drilldown", this.params({ ...f, layers: [layer] }, { facets: JSON.stringify([`${F}cell${res}`]) }), signal);
    return rows.map((r) => ({ cell: r.value, count: Number(r.count) }));
  }

  private provenance(): Promise<Record<string, Row[]>> {
    this.prov ??= fetch(this.provUrl).then((r) => (r.ok ? r.json() : {})).then((j: { layers?: Record<string, Row[]> }) => j.layers ?? {}, () => ({}));
    return this.prov;
  }

  async feature(layer: string, fid: number, withProvenance = false): Promise<FeatureDetail | null> {
    const [rows, prov] = await Promise.all([
      this.rows("pattern-feature", { filter: and([eqOrIn("layer", [layer]), eqOrIn("fid", [fid])]) }),
      withProvenance ? this.provenance() : Promise.resolve({} as Record<string, Row[]>),
    ]);
    if (!rows.length) return null;
    return this.named(featureFromRows([...rows, ...(prov[layer] ?? [])], layer, fid), rows);
  }

  /** A suburb or council (no fid) by layer and code. */
  async featureByCode(layer: string, code: string): Promise<(FeatureDetail & { areaKm2?: number | null }) | null> {
    const rows = await this.rows("pattern-feature", { filter: and([eqOrIn("layer", [layer]), eqOrIn("code", [code])]) });
    if (!rows.length) return null;
    return this.named(featureFromRows(rows, layer, -1), rows);
  }

  /** A folded feature with its area and the names of the areas it lies in. */
  private async named(d: FeatureDetail, rows: Row[]): Promise<FeatureDetail & { areaKm2: number | null }> {
    const area = rows.find((r) => r.p === "https://example.org/asgs/def#areaAlbersSqKm")?.value;
    const names = await this.names.many(d.ancestors.map((a) => a.iri));
    for (const a of d.ancestors) a.label = names.get(a.iri) || a.code;
    return Object.assign(d, { areaKm2: area == null ? null : Number(area) });
  }

  /** Articles for a text query, scoped by area IRIs at one level (ste, sa4, sa3 or sa2). */
  async articles(text: string, scope: ArticleScope | null, size: number, type?: string, signal?: AbortSignal): Promise<{ total: number; hits: ArticleHit[] }> {
    const rows = await this.rows("documents-query", { ...this.docParams(text, scope, type, true), limit: String(size) }, signal);
    const names = await this.names.many(rows.filter((r) => r.iri).map((r) => r.iri));
    return {
      total: rows.length ? Number(rows[0].total) : 0,
      hits: rows.filter((r) => r.iri).map((r) => ({ iri: r.iri, title: names.get(r.iri) || r.iri, url: r.url ?? "", chars: Number(r.chars ?? 0) })),
    };
  }

  /** Matching items per class IRI. */
  async itemCounts(text: string, scope: ArticleScope | null, signal?: AbortSignal): Promise<Record<string, number>> {
    if (this.docFilter) {
      // The type facet counts sideways, so it ignores a type condition: count each type instead.
      const types = TEXT_TYPES;
      const totals = await Promise.all(types.map((type) => this.articles(text, scope, 1, type, signal).then((r) => r.total)));
      return Object.fromEntries(types.map((type, i) => [type, totals[i]]));
    }
    const rows = await this.rows("facet", { ...this.docParams(text, scope), index: "instance", facets: JSON.stringify([`${F}docType`]) }, signal);
    return Object.fromEntries(rows.filter((r) => r.field.endsWith("docType")).map((r) => [r.value, Number(r.count)]));
  }

  /** Matching items of one type per state, sideways (the State facet of a text list). */
  async textStateCounts(text: string, scope: ArticleScope | null, type: string, signal?: AbortSignal): Promise<Record<string, number>> {
    const rows = await this.rows("facet", { ...this.docParams(text, scope, type), index: "instance", facets: JSON.stringify([`${F}docSte`]) }, signal);
    return Object.fromEntries(rows.filter((r) => r.field.endsWith("docSte")).map((r) => [r.value, Number(r.count)]));
  }

  async article(iri: string): Promise<ArticleDetail | null> {
    const rows = await this.rows("documents-item", { item: iri });
    if (!rows.length) return null;
    const attrs: Record<string, string> = {}, terms: Record<string, string[]> = {};
    for (const r of rows) {
      const k = r.p && ITEM_ATTR[r.p];
      if (k && ITEM_TERMS.has(k)) (terms[k] ??= []).push(r.value);
      else if (k && !(k in attrs)) attrs[k] = r.value;
    }
    for (const v of Object.values(terms)) v.sort();
    const regionRows = rows.filter((r) => r.p === DCT + "spatial"), sa2Rows = rows.filter((r) => !r.p && r.fid != null);
    const names = await this.names.many([...regionRows, ...sa2Rows].map((r) => r.value));
    const attr = (k: string) => attrs[k] ?? "";
    return {
      iri, type: attr("type"), title: attr("title"), url: attr("url"), revision: attr("revision"), license: attr("license"),
      modified: attr("modified"), abstract: attr("abstract"), chars: Number(attr("chars") || 0),
      source: attr("source"), matchedBy: attr("matchedBy"),
      attrs, terms,
      impacts: rows.filter((r) => r.p === PLC + "impact").map((r) => ({ measure: r.measure, amount: Number(r.value) })),
      regions: regionRows.map((r) => ({ iri: r.value, kind: REGION_KIND[r.class] ?? "", label: names.get(r.value) || r.value })),
      sa2: sa2Rows.map((r) => ({ iri: r.value, fid: Number(r.fid), label: names.get(r.value) || r.value }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }

  /** The full text of one item, fetched when it is opened (documents-text). */
  async itemText(iri: string): Promise<string> {
    return (await this.rows("documents-text", { item: iri }))[0]?.text ?? "";
  }

  /** Mesh Block fids of the regions the article is about. */
  async articleMeshBlocks(iri: string): Promise<IdSet> {
    return IdSet.fromTsv(await this.call("documents-item-fids", { item: iri }, "tsv"));
  }

  /** The SPARQL text of a published query's current version, from the sqlib API. */
  async queryText(tool: string): Promise<string> {
    const id = encodeURIComponent(`urn:asgs-pattern:query:${tool}`);
    const base = this.base.replace(/\/$/, "");
    const q = await (await fetch(`${base}/queries/${id}`)).json() as { currentVersion?: string };
    const versions = await (await fetch(`${base}/queries/${id}/versions`)).json() as { id: string; queryString: string }[];
    return (versions.find((v) => v.id === q.currentVersion) ?? versions.at(-1))?.queryString ?? "";
  }

  /** Run a published tool with these parameters; the raw SPARQL JSON results and the time. */
  async runRaw(tool: string, params: Record<string, string>): Promise<{ ms: number; body: string; ok: boolean }> {
    const t0 = performance.now();
    const res = await fetch(this.toolUrl(tool, { ...params, f: "json" }));
    return { ms: performance.now() - t0, body: await res.text(), ok: res.ok };
  }

  /** The luc:query values of an address search: every word a prefix of the label or an alias label, the last one also fuzzy. */
  private addressParams(text: string, scope: AddressScope): Record<string, string> {
    const split = text.trim().split(/[\s,\-/]+/).filter(Boolean);
    const words = split.map((w, i) => wordTerm(w, i === split.length - 1));
    const field = scope.layer ? ADDRESS_AREA[scope.layer] : undefined;
    const filter = and([
      eqOrIn("docType", [ADDRESS_TYPE]),
      field && scope.iris?.length ? eqOrIn(field, scope.iris) : null,
      scope.bbox ? { op: "s_intersects", args: [prop("addrLocation"), bboxArg(scope.bbox)] } : null,
    ]);
    return { fields: ADDRESS_FIELDS, query: words.length ? words.join(" AND ") : "*", ...(filter ? { filter } : {}) };
  }

  /** The count of every address, the same for every visitor until the data changes: fetched once per page load. */
  private allAddresses?: Promise<{ total: number; hits: AddressHit[] }>;

  /** G-NAF principal addresses: the total and the first page (addresses-query). */
  async addresses(text: string, scope: AddressScope, size: number, signal?: AbortSignal): Promise<{ total: number; hits: AddressHit[] }> {
    const params = this.addressParams(text, scope);
    if (size <= 1 && params.query === "*" && !scope.bbox && !(scope.layer && scope.iris?.length)) {
      // No signal: a later caller shares the memo, so an abort of this caller must not end it.
      if (!this.allAddresses) {
        const p = this.addressPage(params, 1);
        p.catch(() => { if (this.allAddresses === p) this.allAddresses = undefined; });
        this.allAddresses = p;
      }
      return this.allAddresses;
    }
    return this.addressPage(params, size, signal);
  }

  private async addressPage(params: Record<string, string>, size: number, signal?: AbortSignal): Promise<{ total: number; hits: AddressHit[] }> {
    const rows = await this.rows("addresses-query", { ...params, limit: String(size) }, signal);
    return {
      total: rows.length ? Number(rows[0].total) : 0,
      hits: rows.filter((r) => r.iri).map((r) => ({ iri: r.iri, fid: Number(r.fid), label: r.label ?? r.iri, mb: r.mb ?? "" })),
    };
  }

  /** Fids of the matching addresses, from the index alone (addresses-fids). */
  async addressFids(text: string, scope: AddressScope, limit = 200000, signal?: AbortSignal): Promise<IdSet> {
    return IdSet.fromTsv(await this.call("addresses-fids", { ...this.addressParams(text, scope), limit: String(limit) }, "tsv", signal));
  }

  /** The address with this fid (a click on its point). */
  async addressByFid(fid: number): Promise<AddressHit | null> {
    const filter = and([eqOrIn("docType", [ADDRESS_TYPE]), eqOrIn("addrFid", [fid])]);
    const rows = await this.rows("addresses-query", { fields: ADDRESS_FIELDS, filter, limit: "1" });
    const r = rows.find((x) => x.iri);
    return r ? { iri: r.iri, fid: Number(r.fid), label: r.label ?? r.iri, mb: r.mb ?? "" } : null;
  }

  async address(iri: string): Promise<AddressDetail | null> {
    const rows = await this.rows("address", { address: iri });
    if (!rows.length) return null;
    const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(rows[0].wkt ?? "");
    const areas = new Map<string, AddressDetail["areas"][number]>();
    const names = await this.names.many(rows.map((r) => r.area).filter(Boolean));
    for (const r of rows) if (r.area && !areas.has(r.area)) areas.set(r.area, { iri: r.area, label: names.get(r.area) ?? "", within: r.within?.endsWith("sfWithin") ? "sfWithin" : "broader" });
    return {
      iri, label: rows[0].label, fid: Number(rows[0].fid), mb: rows[0].mb ?? "",
      // The WKT is lat lon (EPSG:7844 axis order).
      point: m ? [Number(m[2]), Number(m[1])] : null,
      areas: [...areas.values()],
    };
  }

  /** Every place of these classes with a point (places-points): IRI, class and WKT. */
  async placesPoints(classes: string[]): Promise<{ iri: string; cls: string; wkt: string }[]> {
    const rows = await this.rows("places-points", { class: classes });
    return rows.map((r) => ({ iri: r.place, cls: r.class, wkt: r.wkt }));
  }

  /** Datasets and measures of the statistics vocabulary (stats-catalogue). */
  async statsCatalogue(): Promise<Row[]> {
    const rows = await this.rows("stats-catalogue", {});
    const names = await this.names.many(rows.map((r) => r.iri));
    return rows.map((r) => ({ ...r, title: names.get(r.iri) || r.iri.replace(/^.*[/#]/, "") }));
  }

  /** Every classification item with its title, from the reference index. */
  async classificationItems(): Promise<[string, string][]> {
    const filter = and([eqOrIn("docType", [CLASSIFICATION_ITEM])]);
    const rows = (await this.rows("documents-query", { index: "reference", filter, limit: "1000" })).filter((r) => r.iri);
    const names = await this.names.many(rows.map((r) => r.iri));
    return rows.map((r) => [r.iri, names.get(r.iri) || r.iri]);
  }

  /** Classification items whose text matches, ranked (the Statistics group of the Results facet). */
  async matchingItems(text: string, signal?: AbortSignal): Promise<string[]> {
    const rows = await this.rows("documents-query", { ...this.docParams(text, null, CLASSIFICATION_ITEM, true), index: "reference", limit: "40" }, signal);
    return rows.filter((r) => r.iri).map((r) => r.iri);
  }

  /** One series over the regions of a level in a box (item-values). */
  async itemValues(dataset: string, item: string | null, measure: string, level: string, bbox: BBox, signal?: AbortSignal):
    Promise<{ fid: number; estimate: number | null; denominator: number | null; rows: number; quality: number }[]> {
    const filter = and([eqOrIn("layer", [level]), { op: "s_intersects", args: [prop("location"), { bbox: [bbox.xmin, bbox.ymin, bbox.xmax, bbox.ymax].map((v) => Number(v.toFixed(6))) }] }]);
    const rows = await this.rows("item-values", { dataset, ...(item ? { item } : {}), measure, filter, limit: "20000" }, signal);
    const q: Record<string, number> = { Good: 1, Acceptable: 2, Poor: 3 };
    return rows.map((r) => ({ fid: Number(r.fid), estimate: r.estimate == null ? null : Number(r.estimate),
      denominator: r.denominator == null ? null : Number(r.denominator), rows: Number(r.rows ?? 0), quality: q[r.quality] ?? 1 }));
  }

  /** Every observation for one Ed4 region and the Ed3 regions that correspond to it (region-statistics). */
  async regionStatistics(region: string): Promise<{ obs?: string; dataset: string; item: string; measure: string; period: string; value: number; source: string; ratio: number }[]> {
    const rows = await this.rows("region-statistics", { region });
    // obs is absent where the server still runs the version of the query without it.
    return rows.map((r) => ({ obs: r.obs, dataset: r.dataset, item: r.item ?? "", measure: r.measure, period: r.period, value: Number(r.value), source: r.source, ratio: Number(r.ratio) }));
  }

  /** Mesh Block fids within a suburb or council (region-fids). */
  async regionMeshBlocks(region: string): Promise<IdSet> {
    return IdSet.fromTsv(await this.call("region-fids", { region }, "tsv"));
  }

  /** Labels and codes of some features of one layer, by fid. */
  async labels(layer: string, fids: number[]): Promise<Map<number, { label: string; code: string; iri: string }>> {
    if (!fids.length) return new Map();
    const rows = await this.rows("features-query", { filter: and([eqOrIn("layer", [layer]), eqOrIn("fid", fids)]), limit: String(fids.length + 5), after: "*" });
    const names = await this.names.many(rows.map((r) => r.iri));
    return new Map(rows.filter((r) => r.fid != null).map((r) => [Number(r.fid), { label: names.get(r.iri) || r.code, code: r.code, iri: r.iri }]));
  }

  /** The Ed4 Mesh Block that holds this point (reference index, s_intersects on its geometry). */
  async meshBlockAt(at: [number, number]): Promise<{ layer: string; fid: number } | null> {
    const filter = and([eqOrIn("layer", ["mb"]), { op: "s_intersects", args: [prop("location"), { type: "Point", coordinates: at.map((v) => Number(v.toFixed(7))) }] }]);
    const rows = await this.rows("features-query", { fields: FEATURE_FIELDS, query: "*", ...(filter ? { filter } : {}), limit: "1", after: "*" });
    const r = rows.find((x) => x.fid != null);
    return r ? { layer: "mb", fid: Number(r.fid) } : null;
  }

  /** A feature's GeoSPARQL WKT, from its RDF (pattern-export-rdf, the one result that carries WKT). */
  async featureWkt(iri: string): Promise<string | null> {
    const ttl = await this.call("pattern-export-rdf", { iris: iri }, null);
    return /geo:asWKT\s+"([^"]+)"/.exec(ttl)?.[1] ?? null;
  }

  /** Ed4 SA1s by code, from their RDF (pattern-export-rdf, 15 to a call): the WKT and the SA2 each lies in.
   *  A code with no Ed4 SA1 is left out. About 13 KB of Turtle per SA1. */
  async sa1Outlines(codes: string[]): Promise<{ code: string; wkt: string; sa2: string | null }[]> {
    const out: { code: string; wkt: string; sa2: string | null }[] = [];
    const base = "https://example.org/asgs/ed4/sa1/";
    const batches = [];
    for (let i = 0; i < codes.length; i += 15) batches.push(codes.slice(i, i + 15));
    for (const ttl of await Promise.all(batches.map((b) => this.call("pattern-export-rdf", { iris: b.map((c) => base + c) }, null)))) {
      // Each subject is its own block: the SA1 with its broader regions, and its geometry with the WKT.
      const wkt = new Map<string, string>(), sa2 = new Map<string, string>();
      for (const block of ttl.split(/\n\s*\n/)) {
        const sub = /^\s*<([^>]+)>/.exec(block)?.[1];
        const code = sub?.startsWith(base) ? sub.slice(base.length).split("/")[0] : null;
        if (!code) continue;
        const w = /geo:asWKT\s+"([^"]+)"/.exec(block)?.[1];
        if (w) wkt.set(code, w);
        const s2 = /<(https:\/\/example\.org\/asgs\/ed4\/sa2\/\d+)>/.exec(block)?.[1];
        if (s2 && !sub!.endsWith("/geometry")) sa2.set(code, s2);
      }
      for (const [code, w] of wkt) out.push({ code, wkt: w, sa2: sa2.get(code) ?? null });
    }
    return out;
  }

  /** Every triple about a resource (resource-describe), as (p, o) terms with their types. */
  async describe(resource: string): Promise<{ p: Term; o: Term }[]> {
    const j = JSON.parse(await this.call("resource-describe", { resource }, "json")) as { results: { bindings: Record<string, Term>[] } };
    return j.results.bindings.filter((b) => b.p && b.o).map((b) => ({ p: b.p, o: b.o }));
  }

  /** The files, etl runs and source downloads behind datasets or named graphs (provenance-of): one row
   *  per entity, file and source, with the run's decisions as one space-separated field. */
  async provenanceOf(entities: string[]): Promise<Row[]> {
    return entities.length ? this.rows("provenance-of", { entity: entities }) : [];
  }

  /** The etl runs that read each source download (source-runs): rows of source, run and job. */
  async sourceRuns(sources: string[]): Promise<Row[]> {
    return sources.length ? this.rows("source-runs", { source: sources }) : [];
  }

  exportRdfUrl(iris: string[]): string {
    return this.toolUrl("pattern-export-rdf", { iris });
  }
}
