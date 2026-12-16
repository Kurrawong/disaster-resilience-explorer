// ArcGIS Maps SDK adapter over pattern/web/src/arcgis-map.ts (the esri-sop-client), unchanged:
// ParquetLayer per level over the release's SOP files, cell colouring, hit styling with a
// featureEffect. Cells and the per-level overviews are the release's SOP cell files.
import esriConfig from "@arcgis/core/config.js";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import Graphic from "@arcgis/core/Graphic.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import Polygon from "@arcgis/core/geometry/Polygon.js";
import FeatureFilter from "@arcgis/core/layers/support/FeatureFilter.js";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils.js";
import type Point from "@arcgis/core/geometry/Point.js";
import type ParquetLayerView from "@arcgis/core/views/layers/ParquetLayerView.js";
import type { GraphicHit } from "@arcgis/core/views/types.js";
import type { ClickEvent } from "@arcgis/core/views/input/types.js";
import "@arcgis/core/assets/esri/themes/light/main.css";
import { ArcgisMap } from "../../../../web/src/arcgis-map.ts";
import { registryFromManifest, type Registry } from "../../../../web/src/layer-registry.ts";
import type { BBox } from "../../../../web/src/search-client.ts";
import {
  autoLevel, km, ringBBox, shapeRing, isFeatureRef,
  type Events, type FeatureRef, type Hits, type Level, type MapAdapter, type Metric, type MountContext, type Scope, type Shape, type Tool, type ViewInfo,
} from "../adapter.ts";
import { Step } from "../metrics.ts";


function abs(url: string): string {
  return new URL(url, location.href).href;
}

export class ArcgisAdapter implements MapAdapter {
  readonly engine = "arcgis" as const;
  private m!: ArcgisMap;
  private registry!: Registry;
  private handlers: Partial<{ [K in keyof Events]: Events[K] }> = {};
  private want: Level | "auto" = "sa2";
  private level: Level = "sa2";
  private graphics = new GraphicsLayer({ title: "scope" });
  private draft = new GraphicsLayer({ title: "draft" });
  private selHandle: { remove(): void } | null = null;
  private scopeHandle: { remove(): void } | null = null;
  private sel: FeatureRef | null = null;
  private scope: Scope = null;
  private tool: Tool = null;
  private moveStep: Step | null = null;
  private accent = "#8a2b1f";

  on<K extends keyof Events>(ev: K, handler: Events[K]): void {
    this.handlers[ev] = handler;
  }

  private emit(m: Metric) {
    this.handlers.metrics?.(m);
  }

  async mount(element: HTMLElement, ctx: MountContext): Promise<void> {
    const step = new Step("paint", 0);
    esriConfig.assetsPath = "./arcgis-assets";
    this.accent = getComputedStyle(element).getPropertyValue("--accent").trim() || this.accent;
    const reg = registryFromManifest(ctx.manifest as never, abs(ctx.data));
    this.registry = reg;
    const div = document.createElement("div");
    div.style.cssText = "position:absolute;inset:0";
    element.append(div);
    this.m = new ArcgisMap(div, reg, ctx.start);
    this.m.mode = "effect";
    const v = this.m.view as unknown as { highlights: unknown[] };
    const rgb = hexRgb(this.accent);
    v.highlights = [
      { name: "default", color: rgb, haloOpacity: 1, fillOpacity: 0.1 },
      { name: "scope", color: rgb, haloOpacity: 0.9, fillOpacity: 0 },
    ];
    this.m.view.ui.components = [];
    this.m.addBase();
    this.m.map.addMany([this.graphics, this.draft]);
    await this.m.view.when();
    this.applyLevel();
    reactiveUtils.watch(() => this.m.view.interacting || this.m.view.animation != null, (busy) => { if (busy) this.moveStep ??= new Step("draw"); });
    reactiveUtils.when(() => this.m.view.stationary, () => void this.onStationary(), { initial: false });
    this.m.view.on("click", (e) => void this.onClick(e));
    this.installDrawing();
    await this.idle();
    this.emit(await step.end({ zoom: this.zoom() }));
    this.handlers.view?.(this.view());
  }

  private async idle() {
    await new Promise((r) => setTimeout(r, 50));
    await reactiveUtils.whenOnce(() => !this.m.view.updating);
  }

  private zoom(): number {
    return Math.log2(78271.517 / this.m.view.resolution);
  }

  view(): ViewInfo {
    return { bbox: this.m.bbox(), zoom: this.zoom(), level: this.level };
  }

  /** The cell resolution the SDK draws at this scale (its own scale bands). */
  cellRes(): number {
    return this.m.cellRes();
  }

  goTo(b: BBox): void {
    void this.m.goTo(b, false);
  }

  setBoundaries(level: Level | "auto"): void {
    this.want = level;
    if (this.m) this.applyLevel();
  }

  private applyLevel() {
    const next = this.want === "auto" ? autoLevel(this.zoom()) : this.want;
    if (next === this.level && this.m.levels[next]) return;
    this.level = next;
    this.m.showLevel(next);
    this.applyHighlights();
  }

  private async onStationary() {
    const step = this.moveStep ?? new Step("draw");
    this.moveStep = null;
    if (this.want === "auto") this.applyLevel();
    await this.idle();
    this.emit(await step.end({ zoom: this.zoom(), level: this.level }));
    this.handlers.view?.(this.view());
  }

  async setHits(h: Hits): Promise<void> {
    const step = new Step("hits");
    let n = 0;
    if (h.mode === "none" || h.mode === "areas") {
      this.m.clearHits();
      this.m.hideCellCounts();
    } else if (h.mode === "cells") {
      this.m.showCellCounts({ [h.res]: h.counts });
      n = h.counts.length;
    } else {
      if (!this.m.levels[h.layer]) this.m.showLevel(h.layer);
      await this.m.showHits(h.layer, h.ids);
      n = h.ids.size;
    }
    await this.idle();
    this.emit(await step.end({ mode: h.mode, styled: n }));
  }

  private async highlight(ref: FeatureRef | null, name: string): Promise<{ remove(): void } | null> {
    if (!ref || ref.layer !== this.level) return null;
    const layer = this.m.levels[ref.layer]?.detail;
    if (!layer) return null;
    const lv = (await this.m.view.whenLayerView(layer)) as ParquetLayerView;
    return lv.highlight(new FeatureFilter({ where: `fid = ${ref.fid}` }) as never, { name } as never);
  }

  private applyHighlights() {
    this.selHandle?.remove();
    this.scopeHandle?.remove();
    void this.highlight(this.sel, "default").then((h) => (this.selHandle = h));
    void this.highlight(isFeatureRef(this.scope) ? this.scope : null, "scope").then((h) => (this.scopeHandle = h));
  }

  setSelection(s: FeatureRef | null): void {
    this.sel = s;
    this.applyHighlights();
  }

  private scopeFocus = true;

  setScopeFocus(on: boolean): void {
    if (on === this.scopeFocus) return;
    this.scopeFocus = on;
    this.setScope(this.scope);
  }

  setScope(s: Scope): void {
    this.scope = s;
    this.graphics.removeAll();
    if (s && !isFeatureRef(s)) {
      const ring = shapeRing(s);
      this.graphics.add(new Graphic({
        geometry: new Polygon({ rings: [ring], spatialReference: { wkid: 4326 } }),
        symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: this.accent, width: 2, style: this.scopeFocus ? "solid" : "dash" } } as never,
      }));
    }
    this.applyHighlights();
  }

  private async onClick(e: ClickEvent) {
    if (this.tool === "point" && e.mapPoint) return this.handlers.point?.([e.mapPoint.longitude ?? 0, e.mapPoint.latitude ?? 0]);
    if (this.tool) return;
    const layer = this.m.levels[this.level]?.detail;
    if (!layer) return this.handlers.click?.(null);
    const ht = await this.m.view.hitTest(e, { include: [layer] });
    const g = ht.results.find((r) => r.type === "graphic") as GraphicHit | undefined;
    const fid = Number(g?.graphic.attributes?.fid);
    this.handlers.click?.(g && Number.isFinite(fid) ? { layer: this.level, fid } : null);
  }

  setTool(t: Tool): void {
    this.tool = t;
    this.poly = [];
    this.draft.removeAll();
    const c = this.m?.view.container as HTMLElement | undefined;
    if (c) c.style.cursor = t ? "crosshair" : "";
  }

  private poly: [number, number][] = [];

  private showDraft(ring: [number, number][]) {
    this.draft.removeAll();
    if (ring.length < 2) return;
    this.draft.add(new Graphic({
      geometry: new Polygon({ rings: [[...ring, ring[0]]], spatialReference: { wkid: 4326 } }),
      symbol: { type: "simple-fill", color: [...hexRgb(this.accent), 0.12], outline: { color: this.accent, width: 2, style: "dash" } } as never,
    }));
  }

  private installDrawing() {
    const view = this.m.view;
    const ll = (x: number, y: number): [number, number] => {
      const p = webMercatorUtils.webMercatorToGeographic(view.toMap({ x, y })) as Point;
      return [p.longitude ?? p.x, p.latitude ?? p.y];
    };
    let a: [number, number] | null = null;
    view.on("drag", (e) => {
      if (this.tool !== "box" && this.tool !== "radius") return;
      e.stopPropagation();
      const p = ll(e.x, e.y);
      if (e.action === "start") a = p;
      if (!a) return;
      const ring: [number, number][] = this.tool === "box"
        ? [[a[0], a[1]], [p[0], a[1]], [p[0], p[1]], [a[0], p[1]]]
        : shapeRing({ kind: "radius", center: a, radiusKm: km(a, p), bbox: { xmin: 0, ymin: 0, xmax: 0, ymax: 0 } }).slice(0, -1);
      this.showDraft(ring);
      if (e.action === "end") {
        const start = a;
        a = null;
        this.draft.removeAll();
        let s: Shape;
        if (this.tool === "box") s = { kind: "box", bbox: ringBBox([start, p]) };
        else {
          const r = km(start, p);
          s = { kind: "radius", center: start, radiusKm: r, bbox: ringBBox(ring) };
        }
        this.handlers.draw?.(s);
      }
    });
    view.on("click", (e) => {
      if (this.tool !== "poly") return;
      e.stopPropagation();
      this.poly.push(ll(e.x, e.y));
      this.showDraft(this.poly);
    });
    view.on("double-click", (e) => {
      if (this.tool !== "poly") return;
      e.stopPropagation();
      const ring = this.poly.slice(0, -1);
      this.poly = [];
      this.draft.removeAll();
      if (ring.length >= 3) this.handlers.draw?.({ kind: "poly", ring, bbox: ringBBox(ring) });
    });
  }
}

function hexRgb(c: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [138, 43, 31];
}
