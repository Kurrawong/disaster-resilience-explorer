// Fold the rows of the pattern-feature stored query (pattern/kg/API.md) into one feature.
import type { FeatureDetail } from "./search-client.ts";

const PAT = "https://example.org/pattern#";
/** pattern-feature's predicates, by the attribute each one fills. */
const ATTR: Record<string, string> = {
  "http://purl.org/dc/terms/identifier": "code", "http://www.w3.org/2000/01/rdf-schema#label": "label",
  [`${PAT}layer`]: "layer", [`${PAT}fid`]: "fid", "https://example.org/asgs/def#areaAlbersSqKm": "area",
  "https://example.org/asgs/def#changeLabel": "changeLabel", "http://www.w3.org/1999/02/22-rdf-syntax-ns#type": "entityType",
};
const BOX: Record<string, string> = { [`${PAT}minLon`]: "minLon", [`${PAT}minLat`]: "minLat", [`${PAT}maxLon`]: "maxLon", [`${PAT}maxLat`]: "maxLat" };
const WITHIN = new Set(["http://www.opengis.net/ont/geosparql#sfWithin", "http://www.w3.org/2004/02/skos/core#broaderTransitive"]);

/**
 * Fold pattern-feature rows (f, p, value, layer) into one feature: attributes and bbox by predicate,
 * and the areas it lies in (geo:sfWithin, skos:broaderTransitive) with their layer. Area names are
 * left empty for the caller to fill from the label cache. Rows of prov.json (kind, key, value,
 * label: activity, source, decision) add the provenance.
 */
export function featureFromRows(rows: Record<string, string>[], layer: string, fid: number): FeatureDetail {
  const attr = new Map<string, string>();
  const box: Record<string, number> = {};
  const ancestors = new Map<string, { level: string; code: string; label: string; iri: string }>();
  const provenance: [string, string][] = [];
  const seen = new Set<string>();
  let iri = "";
  for (const r of rows) {
    const { p, kind, key = "", value = "", label = "" } = r;
    if (p) {
      iri ||= r.f ?? "";
      const a = ATTR[p];
      if (a === "entityType") attr.set(a, [attr.get(a), value.replace(/^.*[/#]/, "")].filter(Boolean).join(", "));
      else if (a) { if (!attr.has(a)) attr.set(a, value); }
      else if (BOX[p]) box[BOX[p]] = Number(value);
      else if (WITHIN.has(p) && !ancestors.has(value)) ancestors.set(value, { iri: value, level: r.layer ?? "", label: "", code: value.replace(/^.*\//, "") });
    } else if (kind) {
      const text = kind === "activity" ? `${label || value} (${key})` : kind === "source" ? `${label || value}${key ? ` sha256 ${key.slice(0, 12)}…` : ""}` : label || value;
      if (!seen.has(kind + text)) provenance.push([kind[0].toUpperCase() + kind.slice(1), text]);
      seen.add(kind + text);
    }
  }
  const order = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1"];
  const bbox = Number.isFinite(box.minLon) ? { xmin: box.minLon, ymin: box.minLat, xmax: box.maxLon, ymax: box.maxLat } : null;
  const shown: [string, string][] = [];
  if (attr.has("area")) shown.push(["Area", `${Number(attr.get("area")).toLocaleString("en-AU", { maximumFractionDigits: 2 })} km²`]);
  if (attr.has("changeLabel")) shown.push(["Change", attr.get("changeLabel")!]);
  if (attr.has("entityType")) shown.push(["Type", attr.get("entityType")!]);
  shown.push(["fid", String(fid)]);
  return {
    layer: attr.get("layer") ?? layer, fid, iri, code: attr.get("code") ?? "", label: attr.get("label") ?? "", bbox,
    attributes: shown,
    ancestors: [...ancestors.values()].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)),
    provenance,
  };
}
