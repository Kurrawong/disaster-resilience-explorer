// Statistics for the Area Brief (pattern/stacks/stats-viewer.md): the catalogue of datasets,
// measures and items, the values of one series over the regions of a level, class breaks, the
// SA1 smoothing of choice D2 and the dot sampling. Values come from one of two sources, switchable
// on the page (decision stats-display-parquet):
//   parquet  the display files of release ed4-stats-1 (stacks stats/), read with hyparquet
//   kg       the stored query item-values, per view
// Both give per Ed4 region the estimate and the table total; the region weights (Ed3 rows and
// quality, persons, area, populated area, dot pool size) come from stats/regions-<level>.parquet.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { BBox } from "../../../web/src/search-client.ts";
import type { Kg } from "./kg.ts";

export type Kind = "count" | "rate" | "score" | "decile" | "rank";
export type StatLevel = "sa1" | "sa2" | "sa3" | "sa4" | "ste";
export const STAT_LEVELS: StatLevel[] = ["ste", "sa4", "sa3", "sa2", "sa1"];
export type Mode = "share" | "density" | "dots" | "lq" | "value";
export type Source = "parquet" | "kg";

const DS = "https://example.org/asgs/stat/dataset/";
const LEVEL_CLASS: Record<string, string> = {
  "https://example.org/asgs/def#StatisticalArea1": "sa1", "https://example.org/asgs/def#StatisticalArea2": "sa2",
  "https://example.org/asgs/def#StatisticalArea3": "sa3", "https://example.org/asgs/def#LocalGovernmentArea": "lga",
  "https://example.org/asgs/def#MeshBlock": "mb",
};

export interface Dataset { iri: string; key: string; title: string; levels: string[]; complete: boolean; source: string }
export interface Measure { iri: string; label: string; kind: Kind; unit: string }
interface ColumnRow { dataset: string; level: StatLevel; file: string; col: string; item: string | null; measure: string; kind: Kind; aus: number | null; ausDen: number | null }
/** One item and measure of one dataset, at every display level it has. */
export interface Series {
  id: string;
  dataset: Dataset;
  item: string | null;
  measure: Measure;
  col: string;
  /** Display levels: published ones, and sums of counts for coarser levels. */
  levels: StatLevel[];
  aus: number | null;
  ausDen: number | null;
}
/** The value of a series in one region. */
export interface RegionValue { fid: number; est: number | null; den: number | null; q: number; rows: number; persons: number; km2: number; popkm2: number; parent: number; npool: number }

const short = (iri: string) => iri.replace(DS, "");

export class Catalogue {
  datasets = new Map<string, Dataset>();
  measures = new Map<string, Measure>();
  items = new Map<string, string>();
  series: Series[] = [];
  byId = new Map<string, Series>();

  static async load(kg: Kg, statsUrl: string): Promise<Catalogue> {
    const c = new Catalogue();
    const [cat, items, cols] = await Promise.all([
      kg.statsCatalogue(),
      kg.classificationItems(),
      fetch(statsUrl + "columns.json").then((r) => r.json() as Promise<ColumnRow[]>),
    ]);
    for (const r of cat) {
      if (r.kind === "dataset") {
        const d = c.datasets.get(r.iri) ?? { iri: r.iri, key: short(r.iri), title: r.title, levels: [], complete: r.complete === "true", source: r.source ?? "" };
        if (r.level && LEVEL_CLASS[r.level]) d.levels.push(LEVEL_CLASS[r.level]);
        c.datasets.set(r.iri, d);
      } else c.measures.set(r.iri, { iri: r.iri, label: r.title, kind: r.measureKind as Kind, unit: r.unit ?? "" });
    }
    for (const [iri, title] of items) c.items.set(iri, title);
    const group = new Map<string, Series>();
    for (const r of cols) {
      const ds = c.datasets.get(DS + r.dataset), m = c.measures.get(r.measure);
      if (!ds || !m) continue;
      const id = `${r.dataset}|${r.col}`;
      let s = group.get(id);
      if (!s) group.set(id, (s = { id, dataset: ds, item: r.item, measure: m, col: r.col, levels: [], aus: r.aus, ausDen: r.ausDen }));
      s.levels.push(r.level);
    }
    c.series = [...group.values()].map((s) => ({ ...s, levels: STAT_LEVELS.filter((l) => s.levels.includes(l)) }));
    for (const s of c.series) c.byId.set(s.id, s);
    return c;
  }

  title(s: Series): string {
    return s.item ? c0(this.items.get(s.item) ?? s.item.replace(/^.*\//, "")) : s.measure.label;
  }

  /** The series a dataset maps by default for an item: its first count measure, else its first. */
  forItem(item: string): Series[] {
    const out = new Map<string, Series>();
    for (const s of this.series) {
      if (s.item !== item) continue;
      const have = out.get(s.dataset.iri);
      if (!have || (preferred(s) && !preferred(have))) out.set(s.dataset.iri, s);
    }
    return [...out.values()];
  }

  /** Series of one dataset, one per item (its preferred measure), or every measure when it has no items. */
  ofDataset(ds: string): Series[] {
    const all = this.series.filter((s) => s.dataset.iri === ds);
    if (all.every((s) => !s.item)) return all;
    const out = new Map<string, Series>();
    for (const s of all) {
      const k = s.item ?? "";
      const have = out.get(k);
      if (!have || (preferred(s) && !preferred(have))) out.set(k, s);
    }
    return [...out.values()];
  }

  /** The other measures of the same dataset and item. */
  measuresOf(s: Series): Series[] {
    return this.series.filter((x) => x.dataset.iri === s.dataset.iri && x.item === s.item);
  }
}

const c0 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** The measure a dataset maps by default: persons or responses, all businesses, deaths, dwellings, the decile. */
function preferred(s: Series): boolean {
  return /\/(persons|responses|businesses|deaths|dwellings-approved|seifa-decile|erp-2025)$/.test(s.measure.iri);
}

// ------------------------------------------------------------------ values

/** The modes a series can be drawn in. */
export function modesFor(s: Series): Mode[] {
  if (s.measure.kind !== "count") return s.measure.kind === "rank" ? [] : ["value"];
  const m: Mode[] = [];
  if (s.ausDen) m.push("share");
  m.push("density", "dots");
  if (s.ausDen) m.push("lq");
  return m;
}

export const MODE_LABEL: Record<Mode, string> = { share: "Share", density: "Per km²", dots: "Dots", lq: "vs Australia", value: "Value" };

const SMALL_DEN = 30;

/** The number drawn for a region in a mode; null is no data, NaN is too few. */
export function drawn(s: Series, v: RegionValue | undefined, mode: Mode): number | null {
  if (!v) return s.dataset.complete && s.measure.kind === "count" ? 0 : null;
  const est = v.est ?? (s.dataset.complete && s.measure.kind === "count" ? 0 : null);
  if (est == null) return null;
  if (mode === "value") return est;
  if (mode === "density" || mode === "dots") return v.popkm2 > 0 ? est / v.popkm2 : null;
  if (v.den == null || v.den < SMALL_DEN) return NaN;
  const share = est / v.den;
  if (mode === "share") return share;
  const aus = s.aus && s.ausDen ? s.aus / s.ausDen : null;
  return aus ? share / aus : null;
}

export class StatsData {
  private files = new Map<string, Promise<{ buf: AsyncBuffer; meta: FileMetaData }>>();
  private cols = new Map<string, Promise<Map<number, { v: number | null; den: number | null }>>>();
  private regions = new Map<string, Promise<Map<number, RegionValue>>>();
  /** Last reads, for the strip: source, ms, rows. */
  readonly reads: { what: string; ms: number; rows: number; at: number }[] = [];

  constructor(private base: string, private kg: Kg) {}

  /** The address of a display file, for links. */
  fileUrl(name: string): string {
    return this.base + name;
  }

  private file(name: string) {
    let f = this.files.get(name);
    if (!f) {
      f = (async () => {
        const buf = await asyncBufferFromUrl({ url: this.base + name });
        return { buf, meta: await parquetMetadataAsync(buf) };
      })();
      this.files.set(name, f);
      f.catch(() => this.files.delete(name));
    }
    return f;
  }

  /** Region weights of a level, every region, read once. */
  regionWeights(level: StatLevel): Promise<Map<number, RegionValue>> {
    let p = this.regions.get(level);
    if (!p) {
      p = (async () => {
        const t0 = performance.now();
        const { buf, meta } = await this.file(`regions-${level}.parquet`);
        const rows = (await parquetReadObjects({ file: buf, metadata: meta, compressors })) as Record<string, number | null>[];
        this.reads.push({ what: `regions-${level}`, ms: performance.now() - t0, rows: rows.length, at: Date.now() });
        return new Map(rows.map((r) => [Number(r.fid), {
          fid: Number(r.fid), est: null, den: null, q: Number(r.q ?? 1), rows: Number(r.rows ?? 0), persons: Number(r.persons ?? 0),
          km2: Number(r.km2 ?? 0), popkm2: Number(r.popkm2 ?? 0), parent: Number(r.parent ?? -1), npool: Number(r.npool ?? 0),
        }]));
      })();
      this.regions.set(level, p);
      p.catch(() => this.regions.delete(level));
    }
    return p;
  }

  /** One column of a display file, every region: estimate and table total. */
  private column(s: Series, level: StatLevel): Promise<Map<number, { v: number | null; den: number | null }>> {
    const key = `${s.dataset.key}-${level}|${s.col}`;
    let p = this.cols.get(key);
    if (!p) {
      p = (async () => {
        const t0 = performance.now();
        const { buf, meta } = await this.file(`${s.dataset.key}-${level}.parquet`);
        const names = meta.schema.map((x) => x.name);
        const want = ["fid", s.col, ...(names.includes("den") ? ["den"] : [])];
        const rows = (await parquetReadObjects({ file: buf, metadata: meta, columns: want, compressors })) as Record<string, number | null>[];
        this.reads.push({ what: `${s.dataset.key}-${level} ${s.col}`, ms: performance.now() - t0, rows: rows.length, at: Date.now() });
        return new Map(rows.map((r) => [Number(r.fid), { v: r[s.col] == null ? null : Number(r[s.col]), den: r.den == null ? null : Number(r.den) }]));
      })();
      this.cols.set(key, p);
      p.catch(() => this.cols.delete(key));
    }
    return p;
  }

  /** The series at one level for the regions in a box (kg) or every region (parquet). */
  async values(s: Series, level: StatLevel, source: Source, bbox: BBox, signal?: AbortSignal): Promise<Map<number, RegionValue>> {
    const weights = await this.regionWeights(level);
    const out = new Map<number, RegionValue>();
    if (source === "kg") {
      const t0 = performance.now();
      const rows = await this.kg.itemValues(s.dataset.iri, s.item, s.measure.iri, level, bbox, signal);
      this.reads.push({ what: `item-values ${level}`, ms: performance.now() - t0, rows: rows.length, at: Date.now() });
      for (const r of rows) {
        const w = weights.get(r.fid);
        if (!w) continue;
        out.set(r.fid, { ...w, est: r.estimate, den: r.denominator, rows: r.rows, q: r.quality });
      }
      return out;
    }
    const col = await this.column(s, level);
    for (const [fid, w] of weights) {
      const c = col.get(fid);
      out.set(fid, { ...w, est: c?.v ?? null, den: c?.den ?? null });
    }
    return out;
  }

  private whole = new Map<string, Promise<Map<number, Record<string, number | null>>>>();
  /** Every column of one display file for one region (the region panel at SA3, SA4 and state). */
  async row(datasetKey: string, level: StatLevel, fid: number): Promise<Record<string, number | null> | null> {
    const key = `${datasetKey}-${level}`;
    let p = this.whole.get(key);
    if (!p) {
      p = (async () => {
        const { buf, meta } = await this.file(`${key}.parquet`);
        const rows = (await parquetReadObjects({ file: buf, metadata: meta, compressors })) as Record<string, number | null>[];
        return new Map(rows.map((r) => [Number(r.fid), r]));
      })();
      this.whole.set(key, p);
      p.catch(() => this.whole.delete(key));
    }
    return (await p).get(fid) ?? null;
  }

  /** Points of the dot pool inside a box, grouped by Ed4 SA1 fid, from the row groups the box meets. */
  private dotGroups?: Promise<{ start: number; end: number; bbox: BBox | null }[]>;
  async dotPool(bbox: BBox): Promise<Map<number, Float32Array>> {
    const { buf, meta } = await this.file("dots.parquet");
    this.dotGroups ??= Promise.resolve(rowGroupBoxes(meta));
    const groups = (await this.dotGroups).filter((g) => !g.bbox || intersects(g.bbox, bbox));
    const t0 = performance.now();
    const parts = await Promise.all(groups.map((g) => parquetReadObjects({ file: buf, metadata: meta, rowStart: g.start, rowEnd: g.end, compressors }) as Promise<{ s: number; x: number; y: number }[]>));
    const by = new Map<number, number[]>();
    let n = 0;
    for (const rows of parts) for (const r of rows) {
      let a = by.get(r.s);
      if (!a) by.set(r.s, (a = []));
      a.push(r.x, r.y);
      n++;
    }
    this.reads.push({ what: `dots ${groups.length} row groups`, ms: performance.now() - t0, rows: n, at: Date.now() });
    return new Map([...by].map(([k, v]) => [k, Float32Array.from(v)]));
  }
}

const intersects = (a: BBox, b: BBox) => a.xmin <= b.xmax && a.xmax >= b.xmin && a.ymin <= b.ymax && a.ymax >= b.ymin;

function rowGroupBoxes(meta: FileMetaData): { start: number; end: number; bbox: BBox | null }[] {
  let start = 0;
  return meta.row_groups.map((rg) => {
    const n = Number(rg.num_rows);
    const st = (name: string) => rg.columns.find((c) => c.meta_data?.path_in_schema.join(".") === name)?.meta_data?.statistics;
    const x = st("x"), y = st("y");
    const num = (v: unknown) => (v == null ? null : Number(v));
    const b = x && y && num(x.min_value) != null ? { xmin: num(x.min_value)!, xmax: num(x.max_value)!, ymin: num(y.min_value)!, ymax: num(y.max_value)! } : null;
    const g = { start, end: start + n, bbox: b };
    start += n;
    return g;
  });
}

// ------------------------------------------------------------------ classes

export interface Classes {
  /** Upper bounds of each class but the last, ascending. */
  breaks: number[];
  colors: string[];
  /** Diverging around 1 (vs Australia) or around 5.5 (deciles). */
  diverging: boolean;
  log: boolean;
}

export const SEQ = ["#f3e6cf", "#e3bf8c", "#c98a4f", "#a3542a", "#6e2412"];
const DIV5 = ["#2f6690", "#8fb3cf", "#ece6da", "#d59a6f", "#9a3b1a"];
const DIV10 = ["#1f4e79", "#2f6690", "#5b8db8", "#8fb3cf", "#c5d6e3", "#ecd5c1", "#d59a6f", "#bf6d3f", "#9a3b1a", "#6e2412"];
export const TOO_FEW = "#b8b2a6";

export function classesFor(s: Series, mode: Mode, values: number[]): Classes {
  if (mode === "lq") return { breaks: [0.5, 0.8, 1.25, 2], colors: DIV5, diverging: true, log: true };
  if (s.measure.kind === "decile") return { breaks: [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5], colors: DIV10, diverging: true, log: false };
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const q = (p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))] ?? 0;
  const breaks = [q(0.2), q(0.4), q(0.6), q(0.8)];
  for (let i = 1; i < breaks.length; i++) if (breaks[i] <= breaks[i - 1]) breaks[i] = breaks[i - 1] + Number.EPSILON;
  return { breaks, colors: SEQ, diverging: false, log: mode === "density" || mode === "dots" };
}

export function classOf(c: Classes, x: number): number {
  let k = 0;
  while (k < c.breaks.length && x > c.breaks[k]) k++;
  return k;
}

// ------------------------------------------------------------------ smoothing (choice D2)

/**
 * Shrink each SA1 share toward its SA2 share by the SA1's table total (beta-binomial empirical
 * Bayes): smoothed = (x + m·p) / (n + m), with the prior strength m from the method of moments over
 * the SA1s given: τ² = mean((x/n − p)²) − mean(p(1−p)/n), m = mean(p(1−p)) / τ² − 1.
 */
export function smoothShares(sa1: Map<number, RegionValue>, sa2: Map<number, RegionValue>): { values: Map<number, RegionValue>; m: number } {
  const rows: { v: RegionValue; x: number; n: number; p: number }[] = [];
  for (const v of sa1.values()) {
    const par = sa2.get(v.parent);
    if (!par || v.est == null || !v.den || !par.den || par.est == null) continue;
    rows.push({ v, x: v.est, n: v.den, p: par.est / par.den });
  }
  if (rows.length < 10) return { values: sa1, m: 0 };
  const mean = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0) / rows.length;
  const obs = mean((r) => (r.x / r.n - r.p) ** 2);
  const bin = mean((r) => (r.p * (1 - r.p)) / r.n);
  const tau2 = Math.max(obs - bin, 1e-6);
  const m = Math.max(0, mean((r) => r.p * (1 - r.p)) / tau2 - 1);
  const out = new Map(sa1);
  for (const r of rows) out.set(r.v.fid, { ...r.v, est: ((r.x + m * r.p) / (r.n + m)) * r.n });
  return { values: out, m };
}

// ------------------------------------------------------------------ dots

const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];

/**
 * Dots for one count series: per region, est / N dots, spread over the region's SA1s in
 * proportion to their pool size (about one point per 10 usual residents), taken from the pool
 * points of those SA1s. N is the smallest of 1, 2, 5, 10, … that keeps the dots in view at or
 * under the budget.
 */
export function sampleDots(values: Map<number, RegionValue>, sa1ToRegion: (sa1: number) => number | undefined, pool: Map<number, Float32Array>,
  sa1Pool: (sa1: number) => number, bbox: BBox, budget = 20000): { xy: Float32Array; per: number; total: number } {
  const want: { pts: Float32Array; d: number }[] = [];
  let sum = 0;
  for (const [sa1, pts] of pool) {
    const r = sa1ToRegion(sa1);
    const v = r == null ? undefined : values.get(r);
    if (!v || !v.est || v.est <= 0 || !v.npool) continue;
    const d = (v.est * sa1Pool(sa1)) / v.npool;
    want.push({ pts, d });
    let inView = 0;
    for (let i = 0; i < pts.length; i += 2) if (pts[i] >= bbox.xmin && pts[i] <= bbox.xmax && pts[i + 1] >= bbox.ymin && pts[i + 1] <= bbox.ymax) inView++;
    sum += (d * inView) / Math.max(1, pts.length / 2);
  }
  const per = NICE.find((n) => sum / n <= budget) ?? NICE.at(-1)!;
  const out: number[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const w of want) {
    const exact = w.d / per;
    const d = Math.floor(exact) + (rnd() < exact - Math.floor(exact) ? 1 : 0);
    const n = w.pts.length / 2;
    // A partial shuffle picks distinct pool points; past the pool size, points repeat with a jitter.
    const idx = d < n ? Array.from({ length: n }, (_, k) => k) : null;
    for (let i = 0; i < d; i++) {
      let j: number;
      if (idx && i < n) {
        const k = i + Math.floor(rnd() * (n - i));
        [idx[i], idx[k]] = [idx[k], idx[i]];
        j = idx[i];
      } else j = i < n ? i : Math.floor(rnd() * n);
      const jitter = i < n ? 0 : 0.00025;
      const x = w.pts[2 * j] + (rnd() - 0.5) * jitter, y = w.pts[2 * j + 1] + (rnd() - 0.5) * jitter;
      if (x >= bbox.xmin && x <= bbox.xmax && y >= bbox.ymin && y <= bbox.ymax) out.push(x, y);
    }
  }
  return { xy: Float32Array.from(out), per, total: sum };
}
