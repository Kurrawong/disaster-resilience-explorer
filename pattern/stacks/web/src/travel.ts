// The Travel time layer of the Area Brief (pattern/travel/README.md): minutes by road to the nearest
// hospital, or to the nearest road out of the study area, per SA1 or Mesh Block, for a chosen closure
// scenario; minutes from one hospital when one is clicked; and minutes from one SA1 to every Mesh
// Block (rings). The values are the precomputed files in stacks travel/, joined to the SOP
// geometry by fid through feature-state (decision travel-time-precompute-only).
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { type Choropleth, type Level, type MapAdapter } from "./adapter.ts";

export interface Scenario { id: string; label: string }
/** Travel times of one SA1 or Mesh Block under a scenario: the nearest hospital, and every hospital
 *  within the 360-minute cap, by minutes. */
export interface AreaTravel {
  level: TravelLevel; fid: number; scenario: string;
  nearest: { minutes: number; facility: number } | null;
  reach: { facility: number; minutes: number }[];
  /** Minutes to the nearest road crossing of the study boundary, and its index in exits.csv. */
  exit: { minutes: number; crossing: number } | null;
  /** An SA1's route to its crossing, from its most-populated Mesh Block. */
  route: GeoJSON.LineString | null;
  /** The area has a row in nearest-* (hospital) and exit-* (exit): it is in the precomputed study. */
  calculated: { hospital: boolean; exit: boolean };
}
export interface Facility { index: number; osmId: string; name: string; lon: number; lat: number }
/** What the layer shades: minutes to the nearest hospital, or to the nearest road out of the study area. */
export type TravelMeasure = "hospital" | "exit";
export const MEASURES: { id: TravelMeasure; label: string }[] = [{ id: "exit", label: "Time to get out" }, { id: "hospital", label: "Nearest hospital" }];

/** Upper edges of the minute bins; the last is the 360-minute cap of the precompute. */
export const EDGES = [5, 10, 15, 30, 60, 120, 360];
/** One blue hue, light to dark, in OKLab lightness steps of about 0.077. On the light theme the
 *  lightest class clears 2:1 contrast with --land (#fbf8f1); on the dark theme the darkest clears
 *  2:1 with --land (#27231d). Blue keeps every class apart from the beige land and the outside-study
 *  mask (--land-out). */
const RAMP_LIGHT = ["#7ab4fe", "#599bee", "#4283d4", "#2a6cba", "#0e55a1", "#004081", "#012d5d"];
const RAMP_DARK = ["#d4e6fe", "#a9cefe", "#7cb5fe", "#5a9cee", "#4283d4", "#2a6bba", "#0c54a0"];
/** More than 6 h: a grey apart from the blue ramp. Areas outside the precompute keep the land colour. */
const OVER_LIGHT = "#7d7881", OVER_DARK = "#625e68";
/** The ramp and the over-the-cap colour for the theme drawn now, read from the luminance of --land. */
function rampFor(land: string): { colors: string[]; over: string } {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(land);
  const dark = m ? (parseInt(m[1], 16) + parseInt(m[2], 16) + parseInt(m[3], 16)) / 3 < 128 : false;
  return dark ? { colors: RAMP_DARK, over: OVER_DARK } : { colors: RAMP_LIGHT, over: OVER_LIGHT };
}
/** Mesh Block minutes from one hospital exist from this zoom, where Mesh Blocks are drawn. */
const MB_ZOOM = 9;
export type TravelLevel = "sa1" | "mb";

const binOf = (m: number) => EDGES.findIndex((e) => m <= e);
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** facilities.csv: index,osm_id,"name",lon,lat with double quotes doubled inside the name. */
function parseFacilities(text: string): Facility[] {
  return text.trim().split("\n").slice(1).map((line) => {
    const m = /^(\d+),([^,]+),"((?:[^"]|"")*)",([-\d.]+),([-\d.]+)$/.exec(line);
    if (!m) throw new Error(`facilities.csv: ${line}`);
    return { index: Number(m[1]), osmId: m[2], name: m[3].replace(/""/g, '"'), lon: Number(m[4]), lat: Number(m[5]) };
  });
}

/** exits.csv: index,osm_id,"name",ref,highway,lon,lat; the name falls back to the ref. */
function parseExits(text: string): Facility[] {
  return text.trim().split("\n").slice(1).map((line) => {
    const m = /^(\d+),([^,]+),"((?:[^"]|"")*)",([^,]*),([^,]*),([-\d.]+),([-\d.]+)$/.exec(line);
    if (!m) throw new Error(`exits.csv: ${line}`);
    return { index: Number(m[1]), osmId: m[2], name: m[3].replace(/""/g, '"'), lon: Number(m[6]), lat: Number(m[7]) };
  });
}

export class TravelData {
  scenarios: Scenario[] = [];
  facilities: Facility[] = [];
  /** The road crossings of the study boundary (exits.csv); empty when the stack has none. */
  exits: Facility[] = [];
  /** rings-sa1.parquet is there. */
  hasRings = false;
  private routes: Promise<Map<string, GeoJSON.LineString>> | null = null;
  private ringFile: Promise<{ buf: AsyncBuffer; meta: FileMetaData; groups: Map<number, [number, number]> }> | null = null;
  private rings = new Map<string, Promise<Map<number, number> | null>>();
  private nearestRows = new Map<string, Promise<Record<string, number | null>[]>>();
  private sa1File: Promise<{ buf: AsyncBuffer; meta: FileMetaData; groups: [number, number, number, number][] }> | null = null;
  private surfaces = new Map<string, Promise<Map<number, number>>>();
  private surfaceFile: Promise<{ buf: AsyncBuffer; meta: FileMetaData; groups: Map<string, [number, number]> }> | null = null;

  constructor(private base: string) {}

  /** Read scenarios.json and facilities.csv; false when the stack has no travel files. */
  async load(): Promise<boolean> {
    const [s, f, x, r] = await Promise.all([fetch(this.base + "scenarios.json"), fetch(this.base + "facilities.csv"),
      fetch(this.base + "exits.csv"), fetch(this.base + "rings-sa1.parquet", { method: "HEAD" })]);
    if (!s.ok || !f.ok) return false;
    this.scenarios = ((await s.json()) as Scenario[]).map(({ id, label }) => ({ id, label }));
    this.facilities = parseFacilities(await f.text());
    if (x.ok) this.exits = parseExits(await x.text());
    this.hasRings = r.ok;
    return this.scenarios.length > 0;
  }

  /** Minutes to the nearest hospital or crossing per fid of a level, for a scenario; null over the cap. */
  async nearest(level: TravelLevel, scenario: string, measure: TravelMeasure = "hospital"): Promise<Map<number, number | null>> {
    const col = `${measure}.${scenario}`;
    return new Map((await this.nearestTable(level, measure)).map((r) => [Number(r.fid), r[col] == null ? null : Number(r[col])]));
  }

  /** Travel times of one SA1 or Mesh Block. A Mesh Block's hospitals come from the row groups of
   *  surfaces-mb.parquet for the scenario (the ones a hospital click reads); an SA1's from its run of
   *  rows in surfaces-sa1.parquet. */
  async area(level: TravelLevel, fid: number, scenario: string): Promise<AreaTravel> {
    const row = (await this.nearestTable(level)).find((r) => Number(r.fid) === fid);
    const m = row?.[`hospital.${scenario}`], f = row?.[`hospital.${scenario}.facility`];
    const nearest = m == null || f == null ? null : { minutes: Number(m), facility: Number(f) };
    let exit: AreaTravel["exit"] = null, route: GeoJSON.LineString | null = null;
    const calculated = { hospital: row != null, exit: false };
    if (this.exits.length) {
      const xr = (await this.nearestTable(level, "exit")).find((r) => Number(r.fid) === fid);
      calculated.exit = xr != null;
      const xm = xr?.[`exit.${scenario}`], xc = xr?.[`exit.${scenario}.crossing`];
      if (xm != null && xc != null) exit = { minutes: Number(xm), crossing: Number(xc) };
      if (level === "sa1") route = (await this.routeMap()).get(`${fid}|${scenario}`) ?? null;
    }
    let reach: { facility: number; minutes: number }[];
    if (level === "mb") {
      const all = await Promise.all(this.facilities.map(async (h) => ({ facility: h.index, minutes: (await this.surface(h.index, scenario)).get(fid) })));
      reach = all.filter((x): x is { facility: number; minutes: number } => x.minutes != null);
    } else {
      const f = await this.sa1Index();
      const gs = f.groups.filter(([, , lo, hi]) => lo <= fid && fid <= hi);
      reach = [];
      if (gs.length) {
        const rows = (await parquetReadObjects({ file: f.buf, metadata: f.meta, rowStart: gs[0][0], rowEnd: gs.at(-1)![1], compressors })) as { facility: number; scenario: string; fid: number; minutes: number }[];
        reach = rows.filter((r) => Number(r.fid) === fid && r.scenario === scenario).map((r) => ({ facility: Number(r.facility), minutes: Number(r.minutes) }));
      }
    }
    reach.sort((a, b) => a.minutes - b.minutes || a.facility - b.facility);
    return { level, fid, scenario, nearest, reach, exit, route, calculated };
  }

  /** exit-routes.geojson, keyed by SA1 fid and scenario: one feature per distinct line, listing
   *  the SA1s and scenarios that take it. */
  private routeMap() {
    this.routes ??= (async () => {
      const r = await fetch(this.base + "exit-routes.geojson");
      if (!r.ok) return new Map<string, GeoJSON.LineString>();
      const fc = (await r.json()) as GeoJSON.FeatureCollection<GeoJSON.LineString, { routes: { fid: number; scenario: string }[] }>;
      return new Map(fc.features.flatMap((f) => f.properties.routes.map((x) => [`${x.fid}|${x.scenario}`, f.geometry] as const)));
    })();
    this.routes.catch(() => { this.routes = null; });
    return this.routes;
  }

  /** Minutes from one SA1 to each Mesh Block fid, for a scenario: the SA1's row group of
   *  rings-sa1.parquet, found by the origin statistics in the footer; null when the SA1 is not an
   *  origin of the precompute. */
  ring(origin: number, scenario: string): Promise<Map<number, number> | null> {
    const key = `${origin}|${scenario}`;
    let p = this.rings.get(key);
    if (!p) {
      p = (async () => {
        const f = await this.ringIndex();
        const g = f.groups.get(origin);
        if (!g) return null;
        const col = `minutes.${scenario}`;
        const rows = (await parquetReadObjects({ file: f.buf, metadata: f.meta, rowStart: g[0], rowEnd: g[1], columns: ["fid", col], compressors })) as Record<string, number | null>[];
        return new Map(rows.filter((r) => r[col] != null).map((r) => [Number(r.fid), Number(r[col])]));
      })();
      p.catch(() => this.rings.delete(key));
      this.rings.set(key, p);
    }
    return p;
  }

  private ringIndex() {
    this.ringFile ??= (async () => {
      const buf = await asyncBufferFromUrl({ url: this.base + "rings-sa1.parquet" });
      const meta = await parquetMetadataAsync(buf);
      const groups = new Map<number, [number, number]>();
      let start = 0;
      for (const rg of meta.row_groups) {
        const n = Number(rg.num_rows);
        groups.set(Number(rg.columns[0].meta_data?.statistics?.min_value), [start, start + n]);
        start += n;
      }
      return { buf, meta, groups };
    })();
    this.ringFile.catch(() => { this.ringFile = null; });
    return this.ringFile;
  }

  /** The footer of surfaces-sa1.parquet: per row group its first row, end row, and fid range. */
  private sa1Index() {
    this.sa1File ??= (async () => {
      const buf = await asyncBufferFromUrl({ url: this.base + "surfaces-sa1.parquet" });
      const meta = await parquetMetadataAsync(buf);
      const fidCol = meta.schema.slice(1).findIndex((c) => c.name === "fid");
      let start = 0;
      const groups = meta.row_groups.map((rg) => {
        const n = Number(rg.num_rows);
        const st = rg.columns[fidCol].meta_data?.statistics;
        const g: [number, number, number, number] = [start, start + n, Number(st?.min_value), Number(st?.max_value)];
        start += n;
        return g;
      });
      return { buf, meta, groups };
    })();
    this.sa1File.catch(() => { this.sa1File = null; });
    return this.sa1File;
  }

  private nearestTable(level: TravelLevel, measure: TravelMeasure = "hospital"): Promise<Record<string, number | null>[]> {
    const name = `${measure === "exit" ? "exit" : "nearest"}-${level}`;
    let p = this.nearestRows.get(name);
    if (!p) {
      p = (async () => {
        const buf = await asyncBufferFromUrl({ url: this.base + `${name}.parquet` });
        return (await parquetReadObjects({ file: buf, compressors })) as Record<string, number | null>[];
      })();
      p.catch(() => this.nearestRows.delete(name));
      this.nearestRows.set(name, p);
    }
    return p;
  }

  /** Minutes from one hospital per Mesh Block fid, for a scenario: one row group of surfaces-mb.parquet. */
  surface(facility: number, scenario: string): Promise<Map<number, number>> {
    const key = `${facility}|${scenario}`;
    let p = this.surfaces.get(key);
    if (!p) {
      p = (async () => {
        const f = await this.surfaceIndex();
        const g = f.groups.get(key);
        if (!g) return new Map<number, number>();
        const rows = (await parquetReadObjects({ file: f.buf, metadata: f.meta, rowStart: g[0], rowEnd: g[1], columns: ["fid", "minutes"], compressors })) as { fid: number; minutes: number }[];
        return new Map(rows.map((r) => [Number(r.fid), Number(r.minutes)]));
      })();
      p.catch(() => this.surfaces.delete(key));
      this.surfaces.set(key, p);
    }
    return p;
  }

  /** The footer of surfaces-mb.parquet: rows of each row group, keyed by its hospital and scenario
   *  from the column statistics (one hospital and one scenario per row group). */
  private surfaceIndex() {
    this.surfaceFile ??= (async () => {
      const buf = await asyncBufferFromUrl({ url: this.base + "surfaces-mb.parquet" });
      const meta = await parquetMetadataAsync(buf);
      const groups = new Map<string, [number, number]>();
      let start = 0;
      const dec = new TextDecoder();
      for (const rg of meta.row_groups) {
        const n = Number(rg.num_rows);
        const st = (i: number) => rg.columns[i].meta_data?.statistics;
        const fac = Number(st(0)?.min_value);
        const sv = st(1)?.min_value as unknown;
        const sc = typeof sv === "string" ? sv : sv instanceof Uint8Array ? dec.decode(sv) : "";
        groups.set(`${fac}|${sc}`, [start, start + n]);
        start += n;
      }
      return { buf, meta, groups };
    })();
    this.surfaceFile.catch(() => { this.surfaceFile = null; });
    return this.surfaceFile;
  }
}

export interface TravelHost {
  adapter: MapAdapter;
  legend: HTMLElement;
  /** Draw these boundaries, or null for the level the person chose. */
  useBoundaries(lv: Level | null): void;
  /** The level the layer shades at a zoom: Mesh Blocks where the level picker (or Auto) draws Mesh
   *  Blocks and their geometry is drawn, else SA1s, as the statistics do. */
  level(zoom: number): TravelLevel;
  busy(n: number): void;
  error(msg: string): void;
  /** The number of areas of a level in the boundaries, if known. */
  total(level: TravelLevel): number | undefined;
}

/** The layer's state and drawing; main.ts owns the controls and calls draw on every redraw. */
export class TravelLayer {
  on = false;
  scenario = "baseline";
  measure: TravelMeasure = "hospital";
  /** The clicked hospital (index in facilities.csv), or null for minutes to the nearest. */
  picked: number | null = null;
  /** The SA1 the rings are drawn from (fid and code), or null. */
  ringFrom: { fid: number; code: string } | null = null;
  private seq = 0;

  constructor(readonly data: TravelData, private host: TravelHost) {}

  get available(): boolean {
    return this.data.scenarios.length > 0;
  }

  setOn(on: boolean) {
    this.on = on;
    this.picked = null;
    this.ringFrom = null;
    if (!this.data.scenarios.some((s) => s.id === this.scenario)) this.scenario = this.data.scenarios[0]?.id ?? "baseline";
    if (!on) {
      this.seq++;
      void this.host.adapter.setChoropleth?.(null);
      this.host.adapter.setFacilities?.(null, null);
      this.host.adapter.setRoute?.(null);
      this.host.useBoundaries(null);
      this.host.legend.hidden = true;
    }
  }

  /** A click on a hospital point: minutes from it. Below the Mesh Block zoom, first zoom in on it. */
  pick(index: number) {
    this.picked = index;
    const h = this.data.facilities[index];
    if (h && this.host.adapter.view().zoom < MB_ZOOM) {
      this.host.adapter.goTo({ xmin: h.lon - 0.45, xmax: h.lon + 0.45, ymin: h.lat - 0.3, ymax: h.lat + 0.3 });
    }
  }

  /** Switch between minutes to the nearest hospital and minutes to get out. */
  setMeasure(m: TravelMeasure) {
    this.measure = m;
    this.picked = null;
    this.host.adapter.setRoute?.(null);
  }

  /** Rings from an SA1: Mesh Blocks shade by minutes from it. Below the Mesh Block zoom, first zoom in
   *  on the point given (the SA1's centre). */
  ring(fid: number, code: string, at: [number, number] | null) {
    this.ringFrom = { fid, code };
    this.picked = null;
    if (at && this.host.adapter.view().zoom < MB_ZOOM) {
      this.host.adapter.goTo({ xmin: at[0] - 0.45, xmax: at[0] + 0.45, ymin: at[1] - 0.3, ymax: at[1] + 0.3 });
    }
  }

  /** Draw an SA1's route out of the study area, or none. */
  showRoute(line: GeoJSON.LineString | null) {
    this.host.adapter.setRoute?.(this.on && this.measure === "exit" ? line : null);
  }

  async draw(): Promise<void> {
    const my = ++this.seq;
    const a = this.host.adapter;
    const zoom = a.view().zoom;
    const picked = this.measure === "hospital" ? this.picked : null;
    const ring = this.ringFrom;
    const level: TravelLevel = picked != null || ring ? "mb" : this.host.level(zoom);
    this.host.busy(1);
    try {
      const values: Map<number, number | null> | null = ring
        ? await this.data.ring(ring.fid, this.scenario)
        : picked != null
          ? await this.data.surface(picked, this.scenario)
          : await this.data.nearest(level, this.scenario, this.measure);
      // The precomputed areas: under a picked hospital or rings, the study's Mesh Blocks (nearest-mb),
      // where one with no minutes is more than 6 h away; rings from an SA1 that is no origin have none.
      const fids = !values ? [] : picked != null || ring ? [...(await this.data.nearest("mb", this.scenario)).keys()] : [...values.keys()];
      if (my !== this.seq) return;
      const cls = new Map<number, number>();
      const counts = new Array(EDGES.length).fill(0);
      let over = 0;
      for (const fid of fids) {
        const m = values!.get(fid);
        if (m == null) { over++; cls.set(fid, -2); continue; }
        const k = binOf(m);
        cls.set(fid, k);
        counts[k]++;
      }
      this.host.useBoundaries(level);
      await a.setHits({ mode: "none" });
      const land = getComputedStyle(this.host.legend).getPropertyValue("--land").trim() || "#fbf8f1";
      const { colors, over: overColor } = rampFor(land);
      const c: Choropleth = { layer: level, cls, colors, tooFew: overColor, hatch: new Map(), dim: new Set(), opacity: 0.88 };
      await a.setChoropleth?.(c);
      if (my !== this.seq) return;
      const pts = this.measure === "exit" ? this.data.exits : this.data.facilities;
      a.setFacilities?.(pts.map((h) => ({
        type: "Feature" as const, id: h.index, properties: { index: h.index, name: h.name },
        geometry: { type: "Point" as const, coordinates: [h.lon, h.lat] },
      })), picked);
      const total = this.host.total(level);
      this.renderLegend(level, counts, over, total == null ? null : Math.max(0, total - fids.length), colors, overColor);
    } catch (e) {
      this.host.error(`travel time: ${(e as Error).message}`);
    } finally {
      this.host.busy(-1);
    }
  }

  /** The Travel time section of the feature panel for one SA1 or Mesh Block. */
  areaHtml(t: AreaTravel, code: string): string {
    const sc = this.data.scenarios.find((x) => x.id === t.scenario);
    const name = (i: number) => esc(this.data.facilities[i]?.name || "Hospital");
    const tip = t.level === "sa1" ? ` title="Mean over the SA1's Mesh Blocks, weighted by persons"` : "";
    const rings = t.level === "sa1" && this.data.hasRings && t.calculated.hospital
      ? `<span class="tog"><button data-a="travel-rings" data-v="${esc(code)}" aria-pressed="${this.ringFrom?.fid === t.fid}" title="Minutes from this SA1 to each Mesh Block">Rings from here</button></span>` : "";
    let h = `<div class="sec tvh"><h2${tip}>Travel time${rings}</h2><div class="crumbs">${esc(sc?.label)}</div>`;
    if (!t.calculated[this.measure]) return h + `<div class="stats"><div class="stat"><b class="num">–</b><span>Not calculated: outside the precomputed study area</span></div></div></div>`;
    if (this.measure === "exit") {
      const x = t.exit, road = x ? this.data.exits[x.crossing]?.name : "";
      const via = t.route ? "Route from the SA1's most-populated Mesh Block" : "";
      return h + (x
        ? `<div class="stats"><div class="stat"${via ? ` title="${via}"` : ""}><b class="num">${x.minutes}</b><span>min to get out${road ? ` by ${esc(road)}` : ""}</span></div></div>`
        : `<div class="stats"><div class="stat"><b class="num">–</b><span>No way out within 6 h</span></div></div>`) + `</div>`;
    }
    h += t.nearest
      ? `<div class="stats"><div class="stat"><b class="num">${t.nearest.minutes}</b><span>min to ${name(t.nearest.facility)}</span></div></div>`
      : `<div class="stats"><div class="stat"><b class="num">–</b><span>No hospital within 6 h</span></div></div>`;
    if (t.reach.length) {
      h += `<h2>Within 6 h <span class="num">${t.reach.length}</span></h2><ul class="tvr">`;
      h += t.reach.slice(0, 10).map((r) => `<li><span>${name(r.facility)}</span><span class="num">${r.minutes} min</span></li>`).join("");
      h += `</ul>`;
    }
    return h + `</div>`;
  }

  private renderLegend(level: TravelLevel, counts: number[], over: number, outside: number | null, colors: string[], overColor: string) {
    const sc = this.data.scenarios.find((s) => s.id === this.scenario);
    const h = this.measure === "hospital" && this.picked != null ? this.data.facilities[this.picked] : null;
    const base = this.measure === "exit" ? "Minutes to get out" : "Minutes to nearest hospital";
    const back = (a: string) => `<button class="x" data-a="${a}" aria-label="${base}" title="${base}">×</button>`;
    const title = this.ringFrom ? `Minutes from ${esc(this.ringFrom.code)}${back("travel-unring")}`
      : h ? `Minutes from ${esc(h.name)}${back("travel-unpick")}` : base;
    const unit = level === "mb" ? "Mesh Blocks" : "SA1s";
    let from = 0;
    const rows = EDGES.map((e, i) => {
      const r = `<div class="fkey"><i style="background:${colors[i]}"></i><span class="num">${from}–${e}</span><span class="n num">${counts[i].toLocaleString("en-AU")}</span></div>`;
      from = e;
      return r;
    }).join("");
    const leg = this.host.legend;
    leg.classList.remove("stat");
    leg.hidden = false;
    leg.innerHTML = `<div class="tvl"><div class="lab"><b>${title}</b></div><div class="lab"><span title="${esc(sc?.label)}">${esc(sc?.label)}</span></div>${rows}
      <div class="fkey"><i style="background:${overColor}"></i><span>More than 6 h</span><span class="n num">${over.toLocaleString("en-AU")}</span></div>
      <div class="fkey" title="Outside the precomputed study area"><i class="nodata"></i><span>Not calculated</span><span class="n num">${outside == null ? "" : outside.toLocaleString("en-AU")}</span></div>
      <div class="lab"><span>${unit}</span></div></div>`;
  }
}
