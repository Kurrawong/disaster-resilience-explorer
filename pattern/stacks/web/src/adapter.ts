// The map adapter: the only map interface the panel code calls (Area Brief mock, "The map
// adapter"). One implementation per engine: maplibre/adapter.ts and arcgis/adapter.ts.
import type { IdSet } from "../../../web/src/id-set.ts";
import type { BBox, CellCount } from "../../../web/src/search-client.ts";

export type Level = "ste" | "sa4" | "sa3" | "sa2" | "sa1" | "mb";
export const BOUNDARY_LEVELS: Level[] = ["sa4", "sa3", "sa2", "sa1", "mb"];

export type Hits =
  | { mode: "none" }
  | { mode: "features"; layer: string; ids: IdSet }
  | { mode: "cells"; res: number; counts: CellCount[] }
  /** Hit counts per area of one boundary level, drawn as shading on those areas (MapLibre only). */
  | { mode: "areas"; layer: string; counts: { fid: number; count: number }[] };

/** A statistic drawn on the regions of one boundary level (the statistics viewer, MapLibre only). */
export interface Choropleth {
  layer: string;
  /** Class index per fid: 0.. for the colours, -2 too few, absent for no data. */
  cls: Map<number, number>;
  colors: string[];
  tooFew: string;
  /** 1 Acceptable (fine hatch), 2 Poor (dense hatch) per fid. */
  hatch: Map<number, number>;
  /** Regions outside the histogram range, drawn faint. */
  dim: Set<number>;
  /** Fill opacity of the classes (lower under dots). */
  opacity?: number;
}

export type Shape =
  | { kind: "box"; bbox: BBox }
  | { kind: "radius"; center: [number, number]; radiusKm: number; bbox: BBox }
  | { kind: "poly"; ring: [number, number][]; bbox: BBox };

export interface FeatureRef {
  layer: string;
  fid: number;
  /** From pattern-feature; lets a reader find the feature without a full scan. */
  bbox?: BBox | null;
}

export type Scope = Shape | FeatureRef | null;
/** point: one click reports its position (the "what is here" tool). */
export type Tool = "box" | "radius" | "poly" | "point" | null;

export interface ViewInfo {
  bbox: BBox;
  /** MapLibre zoom (512 px tiles); the ArcGIS adapter converts its scale. */
  zoom: number;
  /** The boundary level drawn now. */
  level: Level;
}

export interface Metric {
  /** paint: mount to first complete frame; draw: view change to complete frame; hits: setHits to complete frame. */
  kind: "paint" | "draw" | "hits";
  ms: number;
  /** Data bytes and requests (release, stack files and the KG) during the step. */
  bytes: number;
  requests: number;
  /** Page and library code bytes during the step (first paint only, mostly). */
  codeBytes: number;
  at: number;
  detail?: Record<string, unknown>;
}

export interface Events {
  view: (v: ViewInfo) => void;
  click: (f: FeatureRef | null) => void;
  /** A click on an address point: its fid (row of gnaf.parquet). */
  address: (fid: number) => void;
  /** A click on a place point (setPlaces): its IRI. */
  place: (iri: string) => void;
  /** A click on a hospital point of the Travel time layer (setFacilities): its index. */
  facility: (index: number) => void;
  /** A click on a priority cluster's number (setPriority): the number. */
  cluster: (n: number) => void;
  /** A sitrep's evacuation centre marker was clicked: the centre's IRI. */
  centre: (key: string) => void;
  /** An isolated SA1 of a sitrep was clicked: its Ed3 IRI. */
  isolated: (sa1: string) => void;
  draw: (s: Shape) => void;
  /** A click with the point tool: longitude and latitude. */
  point: (at: [number, number]) => void;
  /** A right click on the map: longitude and latitude, and the pixel in the map element. */
  menu: (at: [number, number], px: [number, number]) => void;
  metrics: (m: Metric) => void;
}

/** What a stack's files are, for mount. */
export interface MountContext {
  /** Release directory URL (manifest.json, SOP files). */
  data: string;
  /** Stack files directory URL (stacks.json, tiles/, gnaf/, stats/). */
  stacks: string;
  /** The release's manifest.json and the stacks' stacks.json. */
  manifest: ReleaseManifest;
  stacksManifest: StacksManifest;
  start: BBox;
}

export interface ReleaseManifest {
  release?: string;
  files?: { path: string; bytes?: number }[];
  layers?: Record<string, { file: string; cellOverviews?: Record<string, string> }>;
  cells?: Record<string, { file: string }>;
  provenance?: { json?: string };
}

export interface StacksManifest {
  release?: string;
  layers: Record<string, { minzoom: number }>;
  cellBands: { zoom: [number, number]; res: number }[];
  overviewLayers: string[];
  files: { path: string; bytes: number; rows?: number; rowGroups?: number }[];
}

export interface MapAdapter {
  readonly engine: "maplibre" | "arcgis";
  mount(element: HTMLElement, ctx: MountContext): Promise<void>;
  setBoundaries(level: Level | "auto"): void;
  /** Resolves when the map has drawn the hits. */
  setHits(h: Hits): Promise<void>;
  setScope(s: Scope): void;
  setSelection(s: FeatureRef | null): void;
  setTool(t: Tool): void;
  on<K extends keyof Events>(ev: K, handler: Events[K]): void;
  /** Two helpers beyond the mock's seven methods: the current view, and a move to a box. */
  view(): ViewInfo;
  goTo(b: BBox): void;
  /** A statistic on the regions of a level, or null to stop; replaces the hit styling while on. */
  setChoropleth?(c: Choropleth | null): Promise<void>;
  /** Dots as lon/lat pairs, or null for none. */
  setDots?(xy: Float32Array | null): void;
  /** Address points (GeoJSON points with the fid as id), the selected fid drawn larger; null for none. */
  setAddresses?(points: GeoJSON.Feature[] | null, selected: number | null): void;
  /** Place points (GeoJSON points with properties iri and color); null for none. */
  setPlaces?(points: GeoJSON.Feature[] | null): void;
  /** A drawn scope as the panel in focus (filled: the land outside it shaded, a solid edge) or behind a
   *  region in focus (dashed edge, lighter shade). */
  setScopeFocus?(on: boolean): void;
  /** The selected feature's own shape, for a level the map has no boundaries of, such as a Capital city
   *  area. setSelection to another feature clears it. */
  setSelectionShape?(ref: FeatureRef, shape: GeoJSON.Feature): void;
  /** Outlines of areas to offer, such as the hazard areas on the start card; null for none. */
  setOutlines?(areas: GeoJSON.Feature[] | null): void;
  /** Priority SA1 polygons, and a numbered marker per cluster at a point; null for none. */
  setPriority?(areas: GeoJSON.Feature[] | null, marks: { n: number; at: [number, number] }[]): void;
  /** A sitrep's SA1 polygons (property kind "catchment" or "isolated") and a numbered marker per
   *  evacuation centre; null for none. */
  setSituation?(areas: GeoJSON.Feature[] | null, centres: { key: string; n: number; name: string; at: [number, number]; over: boolean; on: boolean }[]): void;
  /** Property damage blocks of a hazard (GeoJSON polygons with property status); null for none. */
  setDamage?(blocks: GeoJSON.Feature[] | null): void;
  /** Hospital points of the Travel time layer (GeoJSON points with property index), the selected
   *  index drawn larger; null for none. */
  setFacilities?(points: GeoJSON.Feature[] | null, selected: number | null): void;
  /** A route line of the Travel time layer (an SA1's way out of the study area); null for none. */
  setRoute?(line: GeoJSON.LineString | null): void;
  /** A pin at the point a "What is here" asked about; null for none. */
  setHere?(at: [number, number] | null): void;
  /** The cell resolution the engine draws now, when it picks its own (ArcGIS scale bands). */
  cellRes?(): number;
}

/** The boundary level for "auto", from the zoom. */
export function autoLevel(zoom: number): Level {
  return zoom < 4.5 ? "sa4" : zoom < 6 ? "sa3" : zoom < 9 ? "sa2" : zoom < 11 ? "sa1" : "mb";
}

/** The cell resolution drawn at a zoom, from stacks.json. */
export function cellResForZoom(m: StacksManifest, zoom: number): number {
  const b = m.cellBands.find((c) => zoom >= c.zoom[0] && zoom < c.zoom[1]) ?? m.cellBands.at(-1)!;
  return b.res;
}

/** Is a level's detail drawn at this zoom? Below it the map draws the level's cell overview. */
export function detailDrawn(m: StacksManifest, level: string, zoom: number): boolean {
  return zoom >= (m.layers[level]?.minzoom ?? 0);
}

export function isFeatureRef(s: Scope): s is FeatureRef {
  return !!s && "fid" in s;
}

export const shapeBBox = (s: Shape): BBox => s.bbox;

/** A circle as a lon/lat ring, 64 points, on a sphere of radius 6371 km. */
export function circleRing(center: [number, number], radiusKm: number, n = 64): [number, number][] {
  const [lon, lat] = center;
  const d = radiusKm / 6371;
  const φ1 = (lat * Math.PI) / 180, λ1 = (lon * Math.PI) / 180;
  const ring: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const θ = (2 * Math.PI * i) / n;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
    ring.push([(λ2 * 180) / Math.PI, (φ2 * 180) / Math.PI]);
  }
  return ring;
}

export function ringBBox(ring: [number, number][]): BBox {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return { xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys) };
}

/** Distance in km between two lon/lat points (haversine). */
export function km(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const dφ = (b[1] - a[1]) * r, dλ = (b[0] - a[0]) * r;
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dλ / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function shapeRing(s: Shape): [number, number][] {
  if (s.kind === "radius") return circleRing(s.center, s.radiusKm);
  if (s.kind === "poly") return [...s.ring, s.ring[0]];
  const b = s.bbox;
  return [[b.xmin, b.ymin], [b.xmax, b.ymin], [b.xmax, b.ymax], [b.xmin, b.ymax], [b.xmin, b.ymin]];
}
