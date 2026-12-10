// The ArcGIS Maps SDK side: layers from the registry, cell colouring, hit styling. Everything the
// SDK needs is here; the registry, the id set and the search client know nothing of it.
import Map from "@arcgis/core/Map.js";
import MapView from "@arcgis/core/views/MapView.js";
import ParquetLayer from "@arcgis/core/layers/ParquetLayer.js";
import ParquetFilesData from "@arcgis/core/layers/support/ParquetFilesData.js";
import FeatureFilter from "@arcgis/core/layers/support/FeatureFilter.js";
import FeatureEffect from "@arcgis/core/layers/support/FeatureEffect.js";
import Extent from "@arcgis/core/geometry/Extent.js";
import type Point from "@arcgis/core/geometry/Point.js";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils.js";
import type ParquetLayerView from "@arcgis/core/views/layers/ParquetLayerView.js";
import type { IdSet } from "./id-set.ts";
import type { CellFile, LayerSpec, Registry } from "./layer-registry.ts";
import { cellEdgeMetres } from "./layer-registry.ts";
import type { BBox, CellCount } from "./search-client.ts";

/**
 * How hits are styled; ?hl= picks one so each can be measured. effect, filter and highlight take a
 * flat `fid IN (...)` list; the -ranges variants take `(fid >= a AND fid <= b) OR ...`, which on
 * Mesh Blocks did not finish within 120 s at 1,000 runs (README).
 */
export type HighlightMode = "effect" | "filter" | "highlight" | "breaks" | "effect-ranges" | "filter-ranges" | "highlight-ranges";

const INK = [23, 32, 31];
const HIT = [15, 127, 120]; // teal
const AGG = ["#fbf0df", "#f5cf8f", "#eda548", "#c97a10", "#8a4f00"]; // amber ramp, light to dark
const OVERVIEW = ["#e9eeed", "#d3dcda", "#b6c3c0", "#93a29f", "#6f7c7a"]; // grey ramp
const PX_PER_CELL = 6;
const METRES_PER_SCALE = 0.0254 / 96;

const outline = (width: number, alpha = 1) => ({ type: "simple-fill" as const, color: [0, 0, 0, 0], outline: { color: [...INK, alpha], width } });
const fill = (color: number[] | string, line = 0) => ({ type: "simple-fill" as const, color, outline: line ? { color: [...INK, 0.35], width: line } : null });

/** Scale band in which a resolution's cells are the finest at least PX_PER_CELL wide. */
function cellBand(res: number, all: number[], floor = 0): { minScale: number; maxScale: number } {
  const s = (r: number) => cellEdgeMetres(r) / PX_PER_CELL / METRES_PER_SCALE;
  const coarsest = Math.min(...all), finest = Math.max(...all);
  return {
    minScale: res === coarsest ? 0 : s(res),
    maxScale: Math.max(floor, res === finest ? 0 : s(res + 1)),
  };
}

function parquet(url: string, props: Record<string, unknown>): ParquetLayer {
  return new ParquetLayer({ data: new ParquetFilesData({ urls: [url] }), ...props } as ConstructorParameters<typeof ParquetLayer>[0]);
}

export interface LevelLayers {
  spec: LayerSpec;
  detail: ParquetLayer;
  overviews: ParquetLayer[];
}

export class ArcgisMap {
  readonly map = new Map();
  readonly view: MapView;
  readonly levels: Record<string, LevelLayers> = {};
  /** All-cells layers per resolution, coloured from search counts. */
  readonly cellLayers: { res: number; layer: ParquetLayer }[] = [];
  private active: string | null = null;
  private hitHandle: { remove(): void } | null = null;
  private hitLayer: ParquetLayer | null = null;
  mode: HighlightMode = "effect";

  constructor(container: string | HTMLDivElement, private registry: Registry, start: BBox) {
    this.view = new MapView({
      container,
      map: this.map,
      spatialReference: { wkid: 3857 },
      extent: webMercatorUtils.geographicToWebMercator(new Extent({ ...start, spatialReference: { wkid: 4326 } })) as Extent,
      constraints: { snapToZoom: false, minScale: 60_000_000 },
      background: { color: "#f6f8f8" },
      popupEnabled: false,
      ui: { components: ["zoom"] },
    } as ConstructorParameters<typeof MapView>[0]);
    (this.view as unknown as { highlights: unknown }).highlights = [{ name: "default", color: HIT, haloOpacity: 1, fillOpacity: 0.55 }];
  }

  /** The state outline, drawn above everything. */
  outline: ParquetLayer | null = null;

  /** Base layers: the state outline, and one all-cells layer per resolution (hidden until a search). */
  addBase(): void {
    const ste = this.registry.byId("ste") ?? this.registry.byId("aus");
    if (ste) {
      this.outline = parquet(ste.url, { outFields: ["fid"], renderer: { type: "simple", symbol: outline(1.2, 0.9) }, popupEnabled: false, title: "outline" });
      this.map.add(this.outline);
    }
  }

  /**
   * The all-cells layers, one per resolution, added on the first search: a ParquetLayer reads its
   * file's footer when added, even hidden, and these are not needed for the first paint.
   */
  private ensureCellLayers(): void {
    if (this.cellLayers.length) return;
    // pattern-cell-counts answers resolutions 5 to 8.
    const cells = this.registry.cells.filter((c) => c.res >= 5 && c.res <= 8);
    const resList = cells.map((x) => x.res);
    for (const c of cells) {
      const layer = parquet(c.url, { outFields: ["cell"], visible: false, ...cellBand(c.res, resList), renderer: { type: "simple", symbol: fill([0, 0, 0, 0]) }, popupEnabled: false, title: `cells r${c.res}` });
      this.cellLayers.push({ res: c.res, layer });
      this.map.add(layer, 0);
    }
  }

  /** Show one level: its detail where it fits, its overview below that. Layers are made once. */
  showLevel(id: string): LevelLayers | null {
    const spec = this.registry.byId(id);
    if (!spec) return null;
    if (this.active && this.active !== id) {
      if (this.hitLayer) this.clearHits();
      const old = this.levels[this.active];
      if (old) for (const l of [old.detail, ...old.overviews]) l.visible = false;
    }
    this.active = id;
    let lv = this.levels[id];
    if (!lv) {
      const detail = parquet(spec.url, {
        outFields: ["fid"],
        minScale: spec.minScale,
        renderer: { type: "simple", symbol: { type: "simple-fill", color: [255, 255, 255, 0.01], outline: { color: [...INK, 0.45], width: 0.5 } } },
        popupEnabled: false,
        title: spec.label,
      });
      const resList = spec.overviews.map((o) => o.res);
      const overviews = spec.minScale
        ? spec.overviews.map((o: CellFile) =>
            parquet(o.url, { outFields: ["cell", "count"], ...cellBand(o.res, resList, spec.minScale), renderer: rampRenderer("count", OVERVIEW, [1, 5, 20, 80, 300]), popupEnabled: false, title: `${spec.label} r${o.res}` }),
          )
        : [];
      // Below the outline, above the all-cells layers.
      const at = this.outline ? this.map.layers.indexOf(this.outline) : this.map.layers.length;
      this.map.addMany([...overviews, detail], at);
      lv = this.levels[id] = { spec, detail, overviews };
    }
    for (const l of [lv.detail, ...lv.overviews]) l.visible = true;
    return lv;
  }

  /** Metres per pixel at the view's centre latitude. */
  groundResolution(): number {
    const lat = (webMercatorUtils.webMercatorToGeographic(this.view.center) as Point).latitude ?? 0;
    return this.view.resolution * Math.cos((lat * Math.PI) / 180);
  }

  bbox(): BBox {
    const e = webMercatorUtils.webMercatorToGeographic(this.view.extent) as Extent;
    return { xmin: Math.max(-180, e.xmin), ymin: Math.max(-90, e.ymin), xmax: Math.min(180, e.xmax), ymax: Math.min(90, e.ymax) };
  }

  /** Is the active level's detail drawn at the current scale? */
  detailInScale(id: string): boolean {
    const spec = this.registry.byId(id);
    return !!spec && (!spec.minScale || this.view.scale <= spec.minScale);
  }

  /** The cell resolution drawn at the current scale. */
  cellRes(): number {
    this.ensureCellLayers();
    const visible = this.cellLayers.find((c) => {
      const s = this.view.scale;
      return (!c.layer.minScale || s <= c.layer.minScale) && (!c.layer.maxScale || s > c.layer.maxScale);
    });
    return visible?.res ?? this.cellLayers.at(-1)?.res ?? 6;
  }

  /** Colour the all-cells layer of each resolution from counts; hide the level's own overview. */
  showCellCounts(byRes: Record<number, CellCount[]>): void {
    this.ensureCellLayers();
    this.clearHits();
    if (this.active) for (const o of this.levels[this.active]?.overviews ?? []) o.visible = false;
    for (const { res, layer } of this.cellLayers) {
      const counts = byRes[res];
      if (!counts) {
        layer.visible = false;
        continue;
      }
      layer.renderer = cellCountRenderer(counts) as never;
      layer.visible = true;
    }
  }

  /** Start reading the cells drawn at this scale before their counts arrive (transparent until then). */
  prefetchCells(): void {
    this.ensureCellLayers();
    const res = this.cellRes();
    for (const c of this.cellLayers) if (c.res === res && !c.layer.visible) c.layer.visible = true;
  }

  hideCellCounts(): void {
    for (const { layer } of this.cellLayers) layer.visible = false;
    if (this.active) for (const o of this.levels[this.active]?.overviews ?? []) o.visible = true;
  }

  clearHits(): void {
    this.hitHandle?.remove();
    this.hitHandle = null;
    const l = this.hitLayer;
    if (!l) return;
    this.hitLayer = null;
    l.featureEffect = null as never;
    const r = this.baseRenderer.get(l);
    if (r && l.renderer !== r) l.renderer = r as never;
    void this.view.whenLayerView(l).then((lv) => ((lv as ParquetLayerView).filter = null as never));
  }

  private baseRenderer = new WeakMap<ParquetLayer, ParquetLayer["renderer"]>();
  private hitRenderer = new WeakMap<ParquetLayer, ParquetLayer["renderer"]>();

  /** Set a layer's hit renderer once: a renderer change makes the SDK process the layer again. */
  private useHitRenderer(layer: ParquetLayer, make: () => unknown) {
    if (!this.baseRenderer.has(layer)) this.baseRenderer.set(layer, layer.renderer);
    let r = this.hitRenderer.get(layer);
    if (!r) this.hitRenderer.set(layer, (r = make() as ParquetLayer["renderer"]));
    if (layer.renderer !== r) layer.renderer = r as never;
  }

  /** Style the hits of one level. Returns the number of where clauses and runs applied. */
  async showHits(id: string, ids: IdSet): Promise<{ clauses: number; terms: number }> {
    this.hideCellCounts();
    const lv = this.levels[id];
    if (!lv) return { clauses: 0, terms: 0 };
    const layer = lv.detail;
    if (this.hitLayer && this.hitLayer !== layer) this.clearHits();
    this.hitHandle?.remove();
    this.hitHandle = null;
    this.hitLayer = layer;
    if (!this.baseRenderer.has(layer)) this.baseRenderer.set(layer, layer.renderer);
    const view = (await this.view.whenLayerView(layer)) as ParquetLayerView;
    if (this.mode === "breaks") {
      layer.featureEffect = null as never;
      layer.renderer = runsRenderer(ids) as never;
      return { clauses: 1, terms: ids.runCount };
    }
    // One clause: a FeatureFilter takes one where, and several filters do not combine with OR.
    const where = this.mode.endsWith("-ranges") ? ids.toWhere("fid") : [ids.toInList("fid")];
    const clause = where.join(" OR ");
    if (this.mode.startsWith("effect")) {
      this.useHitRenderer(layer, () => ({ type: "simple", symbol: { type: "simple-fill", color: [...HIT, 0.5], outline: { color: [...INK, 0.5], width: 0.5 } } }));
      layer.featureEffect = new FeatureEffect({ filter: new FeatureFilter({ where: clause }), excludedEffect: "grayscale(100%) opacity(25%)" });
    } else if (this.mode.startsWith("filter")) {
      this.useHitRenderer(layer, () => ({ type: "simple", symbol: { type: "simple-fill", color: [...HIT, 0.5], outline: { color: [...HIT, 1], width: 0.75 } } }));
      view.filter = new FeatureFilter({ where: clause });
    } else {
      this.hitHandle = view.highlight(new FeatureFilter({ where: clause }) as never);
    }
    return { clauses: where.length, terms: ids.runCount };
  }

  /** How many features the active level's view draws as hits inside the view. */
  async shownHits(id: string, ids: IdSet): Promise<number> {
    const lv = this.levels[id];
    if (!lv) return 0;
    const view = (await this.view.whenLayerView(lv.detail)) as ParquetLayerView;
    let n = 0;
    const fids = [...ids.fids()];
    for (let i = 0; i < fids.length; i += 20000)
      n += await view.queryFeatureCount({ where: `fid IN (${fids.slice(i, i + 20000).join(",")})`, geometry: this.view.extent, spatialRelationship: "intersects" });
    return n;
  }

  async idle(): Promise<void> {
    await reactiveUtils.whenOnce(() => !this.view.updating);
  }

  async goTo(b: BBox, animate = false): Promise<void> {
    const e = webMercatorUtils.geographicToWebMercator(new Extent({ ...b, spatialReference: { wkid: 4326 } })) as Extent;
    await this.view.goTo(e.expand(1.15), { animate });
  }
}

/** Class breaks over fid: each run is one class drawn as a hit, gaps fall to the default symbol. */
function runsRenderer(ids: IdSet) {
  const hit = { type: "simple-fill", color: [...HIT, 0.6], outline: { color: [...HIT, 1], width: 0.75 } };
  const classBreakInfos = [];
  for (let i = 0; i < ids.runs.length; i += 2) classBreakInfos.push({ minValue: ids.runs[i] - 0.5, maxValue: ids.runs[i + 1] + 0.5, symbol: hit });
  return {
    type: "class-breaks",
    field: "fid",
    defaultSymbol: { type: "simple-fill", color: [180, 190, 188, 0.25], outline: { color: [...INK, 0.25], width: 0.4 } },
    classBreakInfos,
  };
}

function rampRenderer(field: string, ramp: string[], stops: number[]) {
  const classBreakInfos = stops.map((s, i) => ({ minValue: s, maxValue: i + 1 < stops.length ? stops[i + 1] : Number.MAX_SAFE_INTEGER, symbol: fill(ramp[i]) }));
  return { type: "class-breaks", field, classBreakInfos };
}

/** Quantile classes of the counts, each class one unique-value group of cell ids. */
export function cellCountRenderer(counts: CellCount[]) {
  const sorted = counts.map((c) => c.count).sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const edges = [q(0.2), q(0.4), q(0.6), q(0.8)];
  const classes = AGG.map((color) => ({ symbol: fill(color, 0.3), values: [] as string[], label: "" }));
  for (const c of counts) {
    if (!c.count) continue;
    let k = 0;
    while (k < edges.length && c.count > edges[k]) k++;
    classes[k].values.push(c.cell);
  }
  const lo = [sorted[0] ?? 0, ...edges.map((e) => e + 1)];
  classes.forEach((c, i) => (c.label = `${lo[i].toLocaleString()}–${(i < edges.length ? edges[i] : sorted.at(-1) ?? 0).toLocaleString()}`));
  return {
    type: "unique-value",
    field: "cell",
    uniqueValueGroups: [{ classes: classes.filter((c) => c.values.length) }],
  };
}
