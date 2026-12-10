// A resource view, vendored from wrybill (https://github.com/recalcitrantsupplant/wrybill, MIT,
// (c) 2026 David Habgood) at 38ff1e1 and cut down for the provenance panel:
// - ShownValue and showValue from packages/core/src/values.ts;
// - renderValue and the page from packages/render/src/pages.ts, with the canvas, paths, designer,
//   inbound references and Turtle left out;
// - the grouping into Labels and Properties from packages/app/src/pages.ts (showResource).
// Changed: an IRI value links to itself and carries data-res, so the panel opens it in place; the
// prefixes are this KG's.
// As in wrybill, an IRI reads as its label, else a prefixed name, else the whole IRI; nothing is
// derived from part of an IRI.
import { html, url, type SafeHtml } from "./html.ts";

export type Term = { type: "uri" | "literal" | "bnode"; value: string; datatype?: string; "xml:lang"?: string };
export type ShownValue =
  | { kind: "iri"; iri: string; text: string; labelled: boolean }
  | { kind: "literal"; text: string; lang?: string; datatype?: string }
  | { kind: "blank"; text: string };

const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const LABEL_PROPS = new Set(["http://www.w3.org/2004/02/skos/core#prefLabel", "http://www.w3.org/2004/02/skos/core#altLabel",
  "http://www.w3.org/2000/01/rdf-schema#label", "http://purl.org/dc/terms/title", "https://schema.org/name", "http://schema.org/name"]);

/** The prefixes a value or property may be written with when it has no label. */
export const PREFIXES: Record<string, string> = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#", rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#", prov: "http://www.w3.org/ns/prov#", dcterms: "http://purl.org/dc/terms/",
  skos: "http://www.w3.org/2004/02/skos/core#", qb: "http://purl.org/linked-data/cube#", geo: "http://www.opengis.net/ont/geosparql#",
  asgs: "https://example.org/asgs/def#", stat: "https://example.org/asgs/stat/def#", study: "https://example.org/asgs/study/def#",
  hazard: "https://example.org/asgs/hazard/def#", txt: "https://example.org/asgs/text/def#",
};

function compact(iri: string): string | undefined {
  for (const [p, ns] of Object.entries(PREFIXES)) if (iri.startsWith(ns) && /^[\w-]+$/.test(iri.slice(ns.length))) return `${p}:${iri.slice(ns.length)}`;
  return undefined;
}

export function showValue(t: Term, labels: ReadonlyMap<string, string>): ShownValue {
  if (t.type === "uri") {
    const label = labels.get(t.value);
    return { kind: "iri", iri: t.value, text: label || compact(t.value) || t.value, labelled: !!label };
  }
  if (t.type === "literal") {
    const dt = t.datatype;
    return { kind: "literal", text: t.value, lang: t["xml:lang"] || undefined,
      datatype: !t["xml:lang"] && dt && dt !== XSD_STRING ? compact(dt) ?? dt : undefined };
  }
  return { kind: "blank", text: "(blank node)" };
}

export function renderValue(v: ShownValue): SafeHtml {
  switch (v.kind) {
    case "iri":
      return html`<a class="${v.labelled ? "res" : "res iri"}" href="${url(v.iri)}" data-res="${v.iri}" title="${v.iri}">${v.text}</a>`;
    case "literal":
      return html`<span class="lv">${v.text}</span>${v.lang && html`<span class="tag">@${v.lang}</span>`}${v.datatype && html`<span class="tag">${v.datatype}</span>`}`;
    default:
      return html`<span class="lv muted">${v.text}</span>`;
  }
}

const values = (vs: ShownValue[]) => (vs.length ? html`<div class="vals">${vs.map(renderValue)}</div>` : html`<span class="muted">—</span>`);

export interface ResourceRow { key: string; title?: string; values: ShownValue[] }
export interface ResourceSection { title: string; rows: ResourceRow[] }

/** One resource's triples as (p, o) rows, grouped as wrybill groups them, with names from labels. */
export function renderResource(iri: string, rows: { p: Term; o: Term }[], labels: ReadonlyMap<string, string>, back?: { iri: string; label: string }): SafeHtml {
  const keyOf = (p: string) => labels.get(p) || compact(p) || p;
  const props = [...new Set(rows.map((r) => r.p.value))];
  const row = (p: string): ResourceRow => ({ key: keyOf(p), title: p, values: rows.filter((r) => r.p.value === p).map((r) => showValue(r.o, labels)) });
  const types = rows.filter((r) => r.p.value === RDF_TYPE).map((r) => showValue(r.o, labels).text);
  const sections: ResourceSection[] = [
    { title: "Labels", rows: props.filter((p) => LABEL_PROPS.has(p)).map(row) },
    { title: "Properties", rows: props.filter((p) => !LABEL_PROPS.has(p) && p !== RDF_TYPE).sort((a, b) => keyOf(a).localeCompare(keyOf(b))).map(row) },
  ];
  const label = labels.get(iri);
  return html`<article class="wres">
      ${back && html`<a class="back" href="${url(back.iri)}" data-res="${back.iri}">Back to ${back.label}</a>`}
      <header><div class="eyebrow">${types.join(" · ")}</div>
        <h3 class="${label ? "" : "iri"}">${label || iri}</h3>
        <div class="iri-line"><a href="${url(iri)}" target="_blank" rel="noopener">${iri}</a></div></header>
      ${rows.length ? "" : html`<p class="muted">—</p>`}
      ${sections.filter((s) => s.rows.length).map((s) => html`<section><h4>${s.title}</h4>
        <dl class="props">${s.rows.map((r) => html`<dt title="${r.title ?? ""}">${r.key}</dt><dd>${values(r.values)}</dd>`)}</dl></section>`)}
    </article>`;
}
