// MapLibre GL adapter: per boundary level a fill, an edge, a selection line and a scope line; the
// rHEALPix cells; the drawn shape. The boundaries are one GeoJSON source per level, filled after
// each move from the release's SOP files (readers.ts, held.ts). Hits, selection and scope are
// feature-state on the fid (the feature id), so a style change never rebuilds a layer. Cells come
// from tiles/cells.mvt.pmtiles.
import { DAMAGE } from "../studyui.ts";
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, StyleSpecification, LayerSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import type { BBox } from "../../../../web/src/search-client.ts";
import {
  autoLevel, km, ringBBox, shapeRing, isFeatureRef,
  type Choropleth, type Events, type FeatureRef, type Hits, type Level, type MapAdapter, type Metric, type MountContext, type Scope, type Shape, type Tool, type ViewInfo,
} from "../adapter.ts";
import { Step } from "../metrics.ts";
import { SopReader } from "./readers.ts";
import { READ_PAD, contains, fidSig, padBox } from "./held.ts";

const LEVELS: Level[] = ["ste", "sa4", "sa3", "sa2", "sa1", "mb"];
const RAMP = [0.14, 0.3, 0.48, 0.68, 0.9];
const OVERVIEW_STOPS = [1, 5, 20, 80, 300];

let protocolAdded = false;

function css(el: HTMLElement, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

function abs(url: string): string {
  return new URL(url, location.href).href;
}

/** A diagonal hatch tile: one line per tile of the given size, in the given colour. */
function hatchImage(size: number, color: string): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  const hex = /^#?([0-9a-f]{6})$/i.exec(color)?.[1] ?? "1d1b18";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if ((x + y) % size !== 0) continue;
    const o = (y * size + x) * 4;
    data.set([r, g, b, 150], o);
  }
  return { width: size, height: size, data };
}

export class MaplibreAdapter implements MapAdapter {
  readonly engine = "maplibre" as const;
  private map!: MlMap;
  private ctx!: MountContext;
  private handlers: Partial<{ [K in keyof Events]: Events[K] }> = {};
  private want: Level | "auto" = "sa2";
  private level: Level = "sa2";
  private readers = new Map<string, SopReader>();
  private hitTarget: { source: string } | null = null;
  private cellsOn = false;
  private sel: FeatureRef | null = null;
  private scope: Scope = null;
  private scopeFocus = true;
  private tool: Tool = null;
  private readSeq = 0;
  private readAbort: AbortController | null = null;
  private moveStep: Step | null = null;
  private colors!: Record<string, string>;
  /** Per level: what its GeoJSON source holds. key is the level of detail (and the zoom for SOP),
   *  box the area read, sig a hash of the fids. A view inside box with the same key needs no read,
   *  and a read with the same sig needs no setData, which makes MapLibre index every feature again. */
  private held = new Map<string, { key: string; box: BBox | null; sig: string }>();

  on<K extends keyof Events>(ev: K, handler: Events[K]): void {
    this.handlers[ev] = handler;
  }

  private emit(m: Metric) {
    this.handlers.metrics?.(m);
  }

  private sourceFor(layer: string): { source: string } {
    return { source: `v-${layer}` };
  }

  async mount(element: HTMLElement, ctx: MountContext): Promise<void> {
    this.ctx = ctx;
    const step = new Step("paint", 0);
    if (!protocolAdded) {
      // The bundle does not carry MapLibre's worker; the build copies it beside the page.
      maplibregl.setWorkerUrl(new URL("./maplibre-gl-worker.mjs", location.href).href);
      maplibregl.addProtocol("pmtiles", new Protocol().tile);
      protocolAdded = true;
    }
    const c = (this.colors = {
      land: css(element, "--land", "#fbf8f1"), landOut: css(element, "--land-out", "#e9e4d9"), sea: css(element, "--sea", "#d5dfe2"),
      line: css(element, "--line", "#b9ae99"), edge: css(element, "--edge", "#958b79"), fg: css(element, "--fg", "#1d1b18"),
      accent: css(element, "--accent", "#8a2b1f"), surface: css(element, "--surface", "#fcfaf6"),
    });
    const sources: StyleSpecification["sources"] = {
      cells: {
        type: "vector", url: `pmtiles://${abs(ctx.stacks + "tiles/cells.mvt.pmtiles")}`,
        promoteId: { cells: "cell", "ov-sa1": "cell", "ov-mb": "cell" },
      } as never,
      draw: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      dots: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      addresses: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      places: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      priority: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      situation: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      facilities: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      travelroute: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      outlines: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      damage: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      scopeShape: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      selShape: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    };
    for (const lv of LEVELS) sources[`v-${lv}`] = { type: "geojson", data: { type: "FeatureCollection", features: [] }, buffer: 64, tolerance: 0.2 } as never;
    const layers: LayerSpecification[] = [{ id: "bg", type: "background", paint: { "background-color": c.landOut } }];
    const m = ctx.stacksManifest;
    // Cell overviews of the dense levels, below their detail zoom.
    for (const ov of m.overviewLayers) {
      const until = m.layers[ov]?.minzoom ?? 24;
      for (const b of m.cellBands) {
        if (b.zoom[0] >= until) continue;
        layers.push({
          id: `ov-${ov}-r${b.res}`, type: "fill", source: "cells", "source-layer": `ov-${ov}`, minzoom: b.zoom[0], maxzoom: Math.min(b.zoom[1], until),
          filter: ["==", ["get", "res"], b.res], layout: { visibility: "none" },
          paint: { "fill-color": c.edge, "fill-opacity": ["step", ["get", "count"], 0.08, ...OVERVIEW_STOPS.flatMap((s, i) => [s, 0.1 + i * 0.1])] },
        } as LayerSpecification);
      }
    }
    for (const lv of LEVELS) {
      const s = this.sourceFor(lv);
      const src = { source: s.source };
      const minzoom = m.layers[lv]?.minzoom ?? 0;
      if (lv !== "ste") {
        layers.push({
          id: `${lv}-fill`, type: "fill", ...src, minzoom, layout: { visibility: "none" },
          paint: {
            "fill-color": ["case", ["boolean", ["feature-state", "hit"], false], c.accent, c.land],
            "fill-opacity": ["case", ["boolean", ["feature-state", "hit"], false], 0.45, 1],
          },
        } as LayerSpecification);
      } else {
        layers.push({ id: "ste-land", type: "fill", ...src, paint: { "fill-color": c.land } } as LayerSpecification);
      }
    }
    for (const b of m.cellBands) {
      layers.push({
        id: `cells-r${b.res}`, type: "fill", source: "cells", "source-layer": "cells", minzoom: b.zoom[0], maxzoom: b.zoom[1],
        filter: ["==", ["get", "res"], b.res], layout: { visibility: "none" },
        paint: {
          "fill-color": c.accent,
          "fill-opacity": ["match", ["coalesce", ["feature-state", "cls"], -1], ...RAMP.flatMap((a, i) => [i, a]), 0] as never,
          "fill-outline-color": c.surface,
        },
      } as LayerSpecification);
    }
    for (const lv of LEVELS) {
      if (lv === "ste") continue;
      const s = this.sourceFor(lv);
      const src = { source: s.source };
      for (const h of [1, 2]) layers.push({
        id: `${lv}-hatch${h}`, type: "fill", ...src, minzoom: m.layers[lv]?.minzoom ?? 0, layout: { visibility: "none" },
        paint: { "fill-pattern": `hatch${h}`, "fill-opacity": ["case", ["==", ["coalesce", ["feature-state", "h"], 0], h], 1, 0] },
      } as LayerSpecification);
    }
    for (const lv of LEVELS) {
      const s = this.sourceFor(lv);
      const src = { source: s.source };
      const minzoom = m.layers[lv]?.minzoom ?? 0;
      if (lv !== "ste") {
        layers.push({
          id: `${lv}-line`, type: "line", ...src, minzoom, layout: { visibility: "none" },
          paint: { "line-color": lv === "mb" || lv === "sa1" ? c.line : c.edge, "line-width": lv === "sa4" ? 1.3 : lv === "sa3" ? 1.1 : lv === "sa2" ? 0.9 : 0.5 },
        } as LayerSpecification);
      }
    }
    // State outline above the boundaries, then scope and selection lines for every level.
    {
      const s = this.sourceFor("ste");
      layers.push({ id: "ste-line", type: "line", source: s.source, paint: { "line-color": c.fg, "line-width": 1.6, "line-opacity": 0.8 } } as LayerSpecification);
    }
    // The overviews were added before the state land fill, which is opaque and hid them everywhere
    // but past the coast. Draw them on the land instead.
    const ovs = layers.filter((l) => l.id.startsWith("ov-"));
    const rest = layers.filter((l) => !l.id.startsWith("ov-"));
    const land = rest.findIndex((l) => l.id === "ste-land");
    layers.splice(0, layers.length, ...rest.slice(0, land + 1), ...ovs, ...rest.slice(land + 1));
    layers.push({ id: "scope-mask", type: "fill", source: "scopeShape", filter: ["==", ["get", "role"], "mask"], paint: { "fill-color": c.landOut, "fill-opacity": this.scopeFocus ? 0.72 : 0.35 } });
    layers.push({ id: "scope-shape", type: "line", source: "scopeShape", filter: ["==", ["get", "role"], "edge"], paint: { "line-color": c.accent, "line-width": 2, ...(this.scopeFocus ? {} : { "line-dasharray": [3, 2] }) } });
    for (const lv of LEVELS) {
      const s = this.sourceFor(lv);
      const src = { source: s.source };
      layers.push({ id: `${lv}-scope`, type: "line", ...src, paint: { "line-color": c.accent, "line-width": 2.2, "line-dasharray": [3, 2], "line-opacity": ["case", ["boolean", ["feature-state", "scope"], false], 1, 0] } } as LayerSpecification);
      // A faint fill shows what the selection covers, so a hole (an enclave such as the Grafton SA2
      // inside Grafton Surrounds) reads as outside it rather than as a second shape.
      layers.push({ id: `${lv}-selfill`, type: "fill", ...src, paint: { "fill-color": c.accent, "fill-opacity": ["case", ["boolean", ["feature-state", "sel"], false], 0.1, 0] } } as LayerSpecification);
      layers.push({ id: `${lv}-selhalo`, type: "line", ...src, paint: { "line-color": c.surface, "line-width": 4.5, "line-opacity": ["case", ["boolean", ["feature-state", "sel"], false], 1, 0] } } as LayerSpecification);
      layers.push({ id: `${lv}-sel`, type: "line", ...src, paint: { "line-color": c.accent, "line-width": 2.4, "line-opacity": ["case", ["boolean", ["feature-state", "sel"], false], 1, 0] } } as LayerSpecification);
    }
    // The selection of a level with no boundaries here (a Capital city area), drawn from its own WKT.
    layers.push({ id: "selshape-fill", type: "fill", source: "selShape", paint: { "fill-color": c.accent, "fill-opacity": 0.1 } });
    layers.push({ id: "selshape-halo", type: "line", source: "selShape", paint: { "line-color": c.surface, "line-width": 4.5 } });
    layers.push({ id: "selshape", type: "line", source: "selShape", paint: { "line-color": c.accent, "line-width": 2.4 } });
    layers.push({ id: "dots", type: "circle", source: "dots", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 1, 14, 2.4], "circle-color": c.fg, "circle-opacity": 0.75 } });
    layers.push({ id: "addresses", type: "circle", source: "addresses", paint: {
      // MapLibre accepts ["zoom"] only in a top-level interpolate or step.
      "circle-radius": ["interpolate", ["linear"], ["zoom"],
        13, ["case", ["boolean", ["get", "sel"], false], 6.5, 1.6],
        17, ["case", ["boolean", ["get", "sel"], false], 6.5, 4]],
      "circle-color": ["case", ["boolean", ["get", "sel"], false], c.accent, c.fg],
      "circle-stroke-color": c.surface, "circle-stroke-width": ["case", ["boolean", ["get", "sel"], false], 2, 0.5],
      "circle-opacity": 0.85,
    } });
    const pc = css(element, "--b1", "#7a5c1e");
    layers.push({ id: "outlines", type: "line", source: "outlines", paint: { "line-color": css(element, "--b5", "#8a6040"), "line-width": 2, "line-dasharray": [3, 2] } });
    const dc = ["match", ["get", "status"], ...DAMAGE.flatMap((d) => [d.status, d.color]), DAMAGE[DAMAGE.length - 1].color] as never;
    layers.push({ id: "damage-fill", type: "fill", source: "damage", paint: { "fill-color": dc, "fill-opacity": 0.6 } });
    layers.push({ id: "damage-line", type: "line", source: "damage", paint: { "line-color": dc, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 15, 1.5] } });
    layers.push({ id: "priority-fill", type: "fill", source: "priority", paint: { "fill-color": pc, "fill-opacity": 0.32 } });
    layers.push({ id: "priority-line", type: "line", source: "priority", paint: { "line-color": pc, "line-width": 1.4 } });
    const sc = ["match", ["get", "kind"], "isolated", css(element, "--bad", "#b3261e"), css(element, "--b3", "#2e6f8e")] as never;
    layers.push({ id: "situation-fill", type: "fill", source: "situation", paint: { "fill-color": sc, "fill-opacity": 0.3 } });
    layers.push({ id: "situation-line", type: "line", source: "situation", paint: { "line-color": sc, "line-width": 1.4 } });
    layers.push({ id: "places", type: "circle", source: "places", paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 12, 5.5],
      "circle-color": ["get", "color"], "circle-stroke-color": c.surface, "circle-stroke-width": 1, "circle-opacity": 0.9,
    } });
    layers.push({ id: "travelroute-case", type: "line", source: "travelroute", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": c.surface, "line-width": 6 } });
    layers.push({ id: "travelroute", type: "line", source: "travelroute", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": c.accent, "line-width": 3 } });
    layers.push({ id: "facilities", type: "circle", source: "facilities", paint: {
      "circle-radius": ["case", ["boolean", ["get", "sel"], false], 8, 5.5],
      "circle-color": ["case", ["boolean", ["get", "sel"], false], c.accent, c.surface],
      "circle-stroke-color": c.fg, "circle-stroke-width": ["case", ["boolean", ["get", "sel"], false], 2.5, 2],
    } });
    layers.push({ id: "draw-fill", type: "fill", source: "draw", paint: { "fill-color": c.accent, "fill-opacity": 0.12 } });
    layers.push({ id: "draw-line", type: "line", source: "draw", paint: { "line-color": c.accent, "line-width": 2, "line-dasharray": [2, 2] } });

    const b = ctx.start;
    this.map = new maplibregl.Map({
      container: element, style: { version: 8, sources, layers }, bounds: [b.xmin, b.ymin, b.xmax, b.ymax],
      attributionControl: false, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      fadeDuration: 0, renderWorldCopies: false, minZoom: 2,
    });
    this.map.touchZoomRotate.disableRotation();
    (window as unknown as { __map: MlMap }).__map = this.map;
    // Hatch patterns are referenced by the hatch layers; added before load so the style resolves them.
    this.map.on("styleimagemissing", (e) => {
      const h = e.id === "hatch1" ? 1 : e.id === "hatch2" ? 2 : 0;
      if (h && !this.map.hasImage(e.id)) this.map.addImage(e.id, hatchImage(h === 1 ? 8 : 4, c.fg));
    });
    await new Promise<void>((r) => this.map.once("load", () => r()));
    this.applyLevel();
    this.map.on("movestart", () => { this.moveStep ??= new Step("draw"); });
    this.map.on("moveend", () => void this.onMoveEnd());
    this.map.on("click", (e) => this.onClick(e.point));
    this.installDrawing();
    await this.refreshReaders();
    await this.idle();
    this.emit(await step.end({ zoom: this.map.getZoom() }));
    this.handlers.view?.(this.view());
  }

  private idle(): Promise<void> {
    return new Promise((r) => {
      this.map.once("idle", () => r());
      this.map.triggerRepaint();
    });
  }

  view(): ViewInfo {
    const bb = this.map.getBounds();
    return { bbox: { xmin: Math.max(-180, bb.getWest()), ymin: Math.max(-90, bb.getSouth()), xmax: Math.min(180, bb.getEast()), ymax: Math.min(90, bb.getNorth()) }, zoom: this.map.getZoom(), level: this.level };
  }

  goTo(b: BBox): void {
    this.map.fitBounds([b.xmin, b.ymin, b.xmax, b.ymax], { padding: 40, maxZoom: 15, duration: 0 });
  }

  setBoundaries(level: Level | "auto"): void {
    this.want = level;
    if (this.map) this.applyLevel();
  }

  private applyLevel(): boolean {
    const next = this.want === "auto" ? autoLevel(this.map.getZoom()) : this.want;
    const changed = next !== this.level || !this.map.getLayoutProperty(`${next}-fill`, "visibility") || this.map.getLayoutProperty(`${next}-fill`, "visibility") === "none";
    this.level = next;
    for (const lv of LEVELS) {
      if (lv === "ste") continue;
      const vis = lv === next ? "visible" : "none";
      this.map.setLayoutProperty(`${lv}-fill`, "visibility", vis);
      this.map.setLayoutProperty(`${lv}-line`, "visibility", vis);
    }
    this.applyOverviews();
    if (changed) void this.refreshReaders();
    return changed;
  }

  private applyOverviews() {
    for (const ov of this.ctx.stacksManifest.overviewLayers)
      for (const b of this.ctx.stacksManifest.cellBands) {
        const id = `ov-${ov}-r${b.res}`;
        if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", ov === this.level && !this.cellsOn ? "visible" : "none");
      }
  }

  private async onMoveEnd() {
    const step = this.moveStep ?? new Step("draw");
    this.moveStep = null;
    if (this.want === "auto") this.applyLevel();
    await this.refreshReaders();
    await this.idle();
    this.emit(await step.end({ zoom: this.map.getZoom(), level: this.level, read: this.lastRead }));
    this.handlers.view?.(this.view());
  }

  // ------------------------------------------------------------ boundaries

  private reader(level: string): SopReader {
    let r = this.readers.get(level);
    if (r) return r;
    const ctx = this.ctx;
    const file = ctx.manifest.layers?.[level]?.file ?? `${level}.sop.parquet`;
    r = new SopReader(abs(ctx.data + file), ctx.manifest.files?.find((x) => x.path.replace(/^.*\//, "") === file)?.bytes ?? 0);
    this.readers.set(level, r);
    return r;
  }

  /** Read every level the view needs: the state outline, the drawn level, and the levels of the selection and the scope. */
  private async refreshReaders(): Promise<void> {
    const seq = ++this.readSeq;
    this.readAbort?.abort();
    const ctl = (this.readAbort = new AbortController());
    const v = this.view();
    const need = new Set<string>(["ste"]);
    const m = this.ctx.stacksManifest;
    // Only the levels with a boundary file and a source here: a Capital city area has neither.
    const ok = (lv: string) => (LEVELS as string[]).includes(lv) && v.zoom >= (m.layers[lv]?.minzoom ?? 0);
    if (ok(this.level)) need.add(this.level);
    if (this.sel && ok(this.sel.layer)) need.add(this.sel.layer);
    if (isFeatureRef(this.scope) && ok(this.scope.layer)) need.add(this.scope.layer);
    const details: Record<string, unknown> = {};
    try {
      await Promise.all([...need].map(async (lv) => {
        // SOP picks its level of detail from the resolution, so a new whole zoom is a new read.
        const key = `z${Math.floor(v.zoom)}`;
        const held = this.held.get(lv);
        if (held && held.key === key && held.box && contains(held.box, v.bbox)) {
          details[lv] = { held: 1 };
          return;
        }
        const reader = this.reader(lv);
        const box = padBox(v.bbox, READ_PAD);
        let r = await reader.read(box, v.zoom, ctl.signal);
        let covered: BBox | null = box;
        // Over the reader's feature limit the padded box loses features in view: read the view only.
        if (r.detail.limit) {
          r = await reader.read(v.bbox, v.zoom, ctl.signal);
          covered = null;
        }
        if (seq !== this.readSeq) return;
        const sig = fidSig(r.features);
        const same = held?.sig === sig;
        if (!same) (this.map.getSource(`v-${lv}`) as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features: r.features });
        this.held.set(lv, { key, box: covered, sig });
        details[lv] = { features: r.features.length, ...r.detail, ...(same ? { same: 1 } : {}) };
      }));
    } catch (e) {
      if ((e as Error).name !== "AbortError") console.error(e);
      return;
    }
    if (seq !== this.readSeq) return;
    for (const lv of [...this.held.keys()]) {
      if (need.has(lv)) continue;
      (this.map.getSource(`v-${lv}`) as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features: [] });
      this.held.delete(lv);
    }
    this.lastRead = details;
  }

  /** Per level: features drawn, level of detail and pruning, of the last viewport read. */
  lastRead: Record<string, unknown> = {};

  // ------------------------------------------------------------ hits, scope, selection

  async setHits(h: Hits): Promise<void> {
    const step = new Step("hits");
    if (this.hitTarget) {
      this.map.removeFeatureState(this.hitTarget);
      this.hitTarget = null;
    }
    this.map.removeFeatureState({ source: "cells", sourceLayer: "cells" });
    this.cellsOn = h.mode === "cells";
    for (const b of this.ctx.stacksManifest.cellBands) this.map.setLayoutProperty(`cells-r${b.res}`, "visibility", this.cellsOn ? "visible" : "none");
    this.applyOverviews();
    let n = 0;
    if (h.mode === "features") {
      const t = (this.hitTarget = this.sourceFor(h.layer));
      for (const fid of h.ids.fids()) {
        this.map.setFeatureState({ ...t, id: fid }, { hit: true });
        n++;
      }
    } else if (h.mode === "cells") {
      const sorted = h.counts.map((c) => c.count).sort((a, b) => a - b);
      const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
      const edges = [q(0.2), q(0.4), q(0.6), q(0.8)];
      for (const c of h.counts) {
        if (!c.count) continue;
        let k = 0;
        while (k < edges.length && c.count > edges[k]) k++;
        this.map.setFeatureState({ source: "cells", sourceLayer: "cells", id: c.cell }, { cls: k });
        n++;
      }
    } else if (h.mode === "areas") {
      const t = (this.hitTarget = this.sourceFor(h.layer));
      const sorted = h.counts.map((c) => c.count).sort((a, b) => a - b);
      const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
      const edges = [q(0.2), q(0.4), q(0.6), q(0.8)];
      for (const c of h.counts) {
        if (!c.count) continue;
        let k = 0;
        while (k < edges.length && c.count > edges[k]) k++;
        this.map.setFeatureState({ ...t, id: c.fid }, { cls: k });
        n++;
      }
    }
    // Fade the non-hits while hits are shown.
    for (const lv of LEVELS) {
      if (lv === "ste") continue;
      // A choropleth keeps its paint through a clear: a redraw clears the hits, then sets the next
      // choropleth after a frame, and repainting its layer with the land colour here showed that
      // frame blank on every pan and zoom. setChoropleth(null) clears this.choro first.
      if (h.mode === "none" && lv === this.choro?.layer) continue;
      this.map.setPaintProperty(`${lv}-fill`, "fill-opacity", ["case", ["boolean", ["feature-state", "hit"], false], 0.45, h.mode === "features" ? 0.55 : 1]);
      this.map.setPaintProperty(`${lv}-fill`, "fill-color", ["case", ["boolean", ["feature-state", "hit"], false], this.colors.accent, h.mode === "features" ? this.colors.landOut : this.colors.land]);
    }
    if (h.mode === "areas") {
      // The same five-class ramp as the cells, on the areas themselves; areas with no hits fade.
      const cls = ["coalesce", ["feature-state", "cls"], -1];
      this.map.setPaintProperty(`${h.layer}-fill`, "fill-color", ["case", [">=", cls, 0], this.colors.accent, this.colors.landOut] as never);
      this.map.setPaintProperty(`${h.layer}-fill`, "fill-opacity", ["match", cls, ...RAMP.flatMap((a, i) => [i, a]), 0.55] as never);
    }
    await this.idle();
    this.emit(await step.end({ mode: h.mode, styled: n }));
  }

  private choro: Choropleth | null = null;

  async setChoropleth(c: Choropleth | null): Promise<void> {
    const step = new Step("hits");
    const prev = this.choro;
    if (prev) this.map.removeFeatureState(this.sourceFor(prev.layer));
    for (const lv of LEVELS) {
      if (lv === "ste") continue;
      for (const h of [1, 2]) this.map.setLayoutProperty(`${lv}-hatch${h}`, "visibility", c && lv === c.layer ? "visible" : "none");
    }
    this.choro = c;
    if (!c) {
      if (prev) await this.setHits({ mode: "none" });
      return;
    }
    const t = this.sourceFor(c.layer);
    const fids = new Set<number>([...c.cls.keys(), ...c.hatch.keys(), ...c.dim]);
    for (const fid of fids) this.map.setFeatureState({ ...t, id: fid }, { sc: c.cls.get(fid) ?? -1, h: c.hatch.get(fid) ?? 0, dim: c.dim.has(fid) });
    const sc = ["coalesce", ["feature-state", "sc"], -1];
    this.map.setPaintProperty(`${c.layer}-fill`, "fill-color", ["match", sc, ...c.colors.flatMap((col, i) => [i, col]), -2, c.tooFew, this.colors.land] as never);
    this.map.setPaintProperty(`${c.layer}-fill`, "fill-opacity", ["case", ["boolean", ["feature-state", "dim"], false], 0.18, c.opacity ?? 0.92] as never);
    await this.idle();
    this.emit(await step.end({ mode: "choropleth", styled: fids.size }));
  }

  setDots(xy: Float32Array | null): void {
    const f: GeoJSON.Feature[] = [];
    if (xy) for (let i = 0; i < xy.length; i += 2) f.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [xy[i], xy[i + 1]] } });
    (this.map.getSource("dots") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features: f });
  }

  private addrSig = "0:811c9dc5|null";

  setAddresses(points: GeoJSON.Feature[] | null, selected: number | null): void {
    // The same points and selection as drawn: no setData, which would index every point again.
    const sig = `${fidSig(points ?? [])}|${selected}`;
    if (sig === this.addrSig) return;
    this.addrSig = sig;
    const f = (points ?? []).map((p) => ({ ...p, properties: { fid: p.id, sel: p.id === selected } }));
    f.sort((a, b) => Number(a.properties.sel) - Number(b.properties.sel));
    (this.map.getSource("addresses") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features: f });
  }

  setOutlines(areas: GeoJSON.Feature[] | null): void {
    (this.map.getSource("outlines") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: areas ?? [] });
  }

  setDamage(blocks: GeoJSON.Feature[] | null): void {
    (this.map.getSource("damage") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: blocks ?? [] });
  }

  private marks: maplibregl.Marker[] = [];
  setPriority(areas: GeoJSON.Feature[] | null, marks: { n: number; at: [number, number] }[]): void {
    (this.map.getSource("priority") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: areas ?? [] });
    for (const m of this.marks) m.remove();
    this.marks = (areas ? marks : []).map(({ n, at }) => {
      const el = document.createElement("button");
      el.className = "pmark";
      el.textContent = String(n);
      el.setAttribute("aria-label", `Priority cluster ${n}`);
      el.addEventListener("click", (e) => { e.stopPropagation(); this.handlers.cluster?.(n); });
      return new maplibregl.Marker({ element: el }).setLngLat(at).addTo(this.map);
    });
  }

  private centres: maplibregl.Marker[] = [];
  setSituation(areas: GeoJSON.Feature[] | null, centres: { key: string; n: number; name: string; at: [number, number]; over: boolean; on: boolean }[]): void {
    (this.map.getSource("situation") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: areas ?? [] });
    for (const m of this.centres) m.remove();
    this.centres = centres.map(({ key, n, name, at, over, on }) => {
      const el = document.createElement("button");
      el.className = `cmark${over ? " over" : ""}${on ? " on" : ""}`;
      el.textContent = String(n);
      el.title = name;
      el.setAttribute("aria-label", `Evacuation centre ${n}: ${name}`);
      el.addEventListener("click", (e) => { e.stopPropagation(); this.handlers.centre?.(key); });
      return new maplibregl.Marker({ element: el }).setLngLat(at).addTo(this.map);
    });
  }

  setFacilities(points: GeoJSON.Feature[] | null, selected: number | null): void {
    const f = (points ?? []).map((p) => ({ ...p, properties: { ...p.properties, sel: p.properties?.index === selected } }));
    f.sort((a, b) => Number(a.properties.sel) - Number(b.properties.sel));
    (this.map.getSource("facilities") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: f });
    this.map.getCanvas().style.cursor = "";
  }

  setRoute(line: GeoJSON.LineString | null): void {
    (this.map.getSource("travelroute") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: line ? [{ type: "Feature", properties: {}, geometry: line }] : [] });
  }

  private here: maplibregl.Marker | null = null;
  setHere(at: [number, number] | null): void {
    this.here?.remove();
    this.here = null;
    if (!at) return;
    const el = document.createElement("div");
    el.className = "heremark";
    this.here = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(at).addTo(this.map);
  }

  setPlaces(points: GeoJSON.Feature[] | null): void {
    (this.map.getSource("places") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: points ?? [] });
  }

  private setState(ref: FeatureRef | null, key: "sel" | "scope", prev: FeatureRef | null) {
    const has = (r: FeatureRef) => !!this.map.getSource(this.sourceFor(r.layer).source);
    if (prev && has(prev)) this.map.setFeatureState({ ...this.sourceFor(prev.layer), id: prev.fid }, { [key]: false });
    if (ref && has(ref)) this.map.setFeatureState({ ...this.sourceFor(ref.layer), id: ref.fid }, { [key]: true });
  }

  private selShapeOf: FeatureRef | null = null;

  setSelectionShape(ref: FeatureRef, shape: GeoJSON.Feature): void {
    if (!this.sel || this.sel.layer !== ref.layer || this.sel.fid !== ref.fid) return;
    this.selShapeOf = ref;
    (this.map.getSource("selShape") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [shape] });
  }

  setSelection(s: FeatureRef | null): void {
    const prev = this.sel;
    this.sel = s;
    const had = this.selShapeOf;
    if (had && (!s || s.layer !== had.layer || s.fid !== had.fid)) {
      this.selShapeOf = null;
      (this.map.getSource("selShape") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] });
    }
    this.setState(s, "sel", prev);
    if (s && s.layer !== prev?.layer) void this.refreshReaders();
  }

  setScope(s: Scope): void {
    const prev = isFeatureRef(this.scope) ? this.scope : null;
    this.scope = s;
    this.setState(isFeatureRef(s) ? s : null, "scope", prev);
    const src = this.map.getSource("scopeShape") as maplibregl.GeoJSONSource;
    if (s && !isFeatureRef(s)) {
      const ring = shapeRing(s);
      const world: [number, number][] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      src.setData({ type: "FeatureCollection", features: [
        { type: "Feature", properties: { role: "mask" }, geometry: { type: "Polygon", coordinates: [world, [...ring].reverse()] } },
        { type: "Feature", properties: { role: "edge" }, geometry: { type: "LineString", coordinates: ring } },
      ] });
    } else src.setData({ type: "FeatureCollection", features: [] });
    if (isFeatureRef(s) && s.layer !== prev?.layer) void this.refreshReaders();
  }

  setScopeFocus(on: boolean): void {
    if (on === this.scopeFocus) return;
    this.scopeFocus = on;
    if (!this.map?.getLayer("scope-shape")) return;
    this.map.setPaintProperty("scope-mask", "fill-opacity", on ? 0.72 : 0.35);
    this.map.setPaintProperty("scope-shape", "line-dasharray", on ? undefined : [3, 2]);
  }

  // ------------------------------------------------------------ click and drawing

  private onClick(p: maplibregl.Point) {
    if (this.tool) return;
    const fc = this.map.queryRenderedFeatures(p, { layers: ["facilities"] })[0];
    if (fc?.properties?.index != null && this.handlers.facility) return this.handlers.facility(Number(fc.properties.index));
    const pl = this.map.queryRenderedFeatures(p, { layers: ["places"] })[0];
    if (pl?.properties?.iri && this.handlers.place) return this.handlers.place(String(pl.properties.iri));
    const a = this.map.queryRenderedFeatures(p, { layers: ["addresses"] })[0];
    if (a?.properties?.fid != null && this.handlers.address) return this.handlers.address(Number(a.properties.fid));
    // A study's drawn items select themselves in the study panel.
    const st = this.map.queryRenderedFeatures(p, { layers: ["situation-fill", "priority-fill"].filter((id) => this.map.getLayer(id)) })[0];
    if (st?.properties?.kind === "isolated" && this.handlers.isolated) return this.handlers.isolated(String(st.properties.key));
    if (st?.properties?.kind === "catchment" && this.handlers.centre) return this.handlers.centre(String(st.properties.key));
    if (st?.properties?.cluster != null && this.handlers.cluster) return this.handlers.cluster(Number(st.properties.cluster));
    const layers = [`${this.level}-fill`].filter((id) => this.map.getLayer(id));
    const f = this.map.queryRenderedFeatures(p, { layers })[0];
    this.handlers.click?.(f && f.id != null ? { layer: this.level, fid: Number(f.id) } : null);
  }

  setTool(t: Tool): void {
    this.tool = t;
    if (!this.map) return;
    this.map.getCanvas().style.cursor = t ? "crosshair" : "";
    if (t) this.map.dragPan.disable();
    else this.map.dragPan.enable();
    if (t === "poly") this.map.doubleClickZoom.disable();
    else this.map.doubleClickZoom.enable();
    this.poly = [];
    this.drawShape(null);
  }

  private poly: [number, number][] = [];

  private drawShape(ring: [number, number][] | null) {
    (this.map.getSource("draw") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: ring && ring.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] } }] : [],
    });
  }

  private installDrawing() {
    let a: [number, number] | null = null;
    const ll = (e: maplibregl.MapMouseEvent): [number, number] => [e.lngLat.lng, e.lngLat.lat];
    const finish = (s: Shape) => {
      this.drawShape(null);
      this.handlers.draw?.(s);
    };
    this.map.on("mousedown", (e) => {
      if (this.tool !== "box" && this.tool !== "radius") return;
      a = ll(e);
      e.preventDefault();
    });
    this.map.on("mousemove", (e) => {
      if (this.tool === "poly" && this.poly.length) this.drawShape([...this.poly, ll(e)]);
      if (!a) return;
      const b = ll(e);
      if (this.tool === "box") this.drawShape([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]);
      else this.drawShape(shapeRing({ kind: "radius", center: a, radiusKm: km(a, b), bbox: { xmin: 0, ymin: 0, xmax: 0, ymax: 0 } }).slice(0, -1));
    });
    this.map.on("mouseup", (e) => {
      if (!a) return;
      const b = ll(e), start = a;
      a = null;
      if (Math.abs(this.map.project(start).x - e.point.x) + Math.abs(this.map.project(start).y - e.point.y) < 6) return this.drawShape(null);
      if (this.tool === "box") finish({ kind: "box", bbox: ringBBox([start, b]) });
      else {
        const r = km(start, b);
        finish({ kind: "radius", center: start, radiusKm: r, bbox: ringBBox(shapeRing({ kind: "radius", center: start, radiusKm: r, bbox: { xmin: 0, ymin: 0, xmax: 0, ymax: 0 } })) });
      }
    });
    this.map.on("click", (e) => {
      if (this.tool === "point") return this.handlers.point?.(ll(e));
      if (this.tool !== "poly") return;
      this.poly.push(ll(e));
      this.drawShape(this.poly);
    });
    this.map.on("contextmenu", (e) => {
      e.preventDefault();
      this.handlers.menu?.(ll(e), [e.point.x, e.point.y]);
    });
    this.map.on("dblclick", (e) => {
      if (this.tool !== "poly") return;
      e.preventDefault();
      const ring = this.poly.slice(0, -1);
      this.poly = [];
      if (ring.length >= 3) finish({ kind: "poly", ring, bbox: ringBBox(ring) });
    });
  }
}
