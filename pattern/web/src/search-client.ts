// What the page asks the knowledge graph. No map SDK here, so another client (MapLibre) can reuse it.
// The Area Brief's client (stacks/web/src/kg.ts) uses these shapes.
import type { IdSet } from "./id-set.ts";

export interface BBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface Filter {
  /** Plain text as typed; the client escapes it. Empty means every feature. */
  text: string;
  /** Layer the hits are in: aus, ste, gccsa, sa4, sa3, sa2, sa1, mb. */
  layer: string;
  /** Area IRIs; a hit lies in any of them. */
  ancestor: string[];
  changeLabel: string[];
  entityType: string[];
}

export interface Hit {
  iri: string;
  layer: string;
  fid: number;
  code: string;
  label: string;
}

export interface FacetValue {
  value: string;
  count: number;
  /** Area facets: the area's label when the query returns it. */
  label?: string;
}

export interface SearchPage {
  total: number;
  hits: Hit[];
  /** Pass as `after` for the next page; null on the last page. */
  next: string | null;
}

export interface CellCount {
  cell: string;
  count: number;
}

export interface FeatureDetail {
  layer: string;
  fid: number;
  iri: string;
  code: string;
  label: string;
  bbox: BBox | null;
  attributes: [string, string][];
  ancestors: { level: string; code: string; label: string; iri: string }[];
  provenance: [string, string][];
}

export interface SearchClient {
  readonly name: string;
  search(filter: Filter, page: { size: number; after?: string | null; bbox?: BBox }): Promise<SearchPage>;
  /** Facet name to values with counts. `ancestorLevel` picks the area level counted. */
  facets(filter: Filter, ancestorLevel: string): Promise<Record<string, FacetValue[]>>;
  /** Hits whose geometry intersects the box. */
  viewportCount(filter: Filter, bbox: BBox): Promise<number>;
  viewportFids(filter: Filter, bbox: BBox, budget: number): Promise<IdSet>;
  /** Features per cell, each counted in the cell of one point on it. With a box, only features that intersect it. */
  cellCounts(filter: Filter, res: number, bbox?: BBox): Promise<CellCount[]>;
  feature(layer: string, fid: number): Promise<FeatureDetail | null>;
}

/** Lucene-escape typed text and make the last word a prefix. */
export function luceneText(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, "\\$&"));
  if (!words.length) return "*";
  words[words.length - 1] += "*";
  return words.join(" AND ");
}
