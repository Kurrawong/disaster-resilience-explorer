// The G-NAF files of release ed4-gnaf-1 that the Area Brief reads beside the KG (decision
// gnaf-thin-stub-in-kg), in the stack files directory gnaf/ (pattern/gnaf/build.sh step display):
//   records/<n>.parquet  the gnaf.parquet rows of fids n×100,000 onward (records.json)
//   points.parquet       the principal address points: fid, x and y, from gnaf.sop.parquet
//   gnaf.sop.parquet     the same points as SOP, for clients that read SOP
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { BBox } from "../../../web/src/search-client.ts";

export type GnafRecord = Record<string, string | number | null>;

export class GnafFiles {
  private shardsInfo?: Promise<{ rows: number; shardRows: number; file: string } | null>;
  private shards = new Map<number, Promise<{ file: AsyncBuffer; md: FileMetaData }>>();
  private sop?: Promise<PointReader | null>;
  /** What the last points read did, for the timings. */
  lastRead: Record<string, number> = {};

  constructor(private base: string) {}

  /** The gnaf.parquet row of this fid, from the record file that holds it (records.json): one row group is read. */
  async record(fid: number): Promise<GnafRecord | null> {
    this.shardsInfo ??= fetch(this.base + "records.json").then((r) => (r.ok ? r.json() : null), () => null);
    const info = await this.shardsInfo;
    if (!info || fid < 0 || fid >= info.rows) return null;
    const shard = Math.floor(fid / info.shardRows);
    let p = this.shards.get(shard);
    if (!p) {
      p = (async () => {
        const file = await asyncBufferFromUrl({ url: this.base + info.file.replace("{shard}", String(shard)) });
        return { file, md: await parquetMetadataAsync(file, { initialFetchSize: 1 << 16 }) };
      })();
      this.shards.set(shard, p);
    }
    const { file, md } = await p;
    const at = fid - shard * info.shardRows;
    const rows = await parquetReadObjects({ file, metadata: md, rowStart: at, rowEnd: at + 1, compressors });
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v == null ? null : typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : String(v)]));
  }

  /** Principal address points in a box, with the fid as id; null when there is no points file or the box holds too many. */
  async points(bbox: BBox, signal: AbortSignal): Promise<GeoJSON.Feature[] | null> {
    this.sop ??= (async () => {
      try {
        const file = await asyncBufferFromUrl({ url: this.base + "points.parquet" });
        return new PointReader(file, await parquetMetadataAsync(file, { initialFetchSize: 1 << 16 }));
      } catch {
        return null;
      }
    })();
    const reader = await this.sop;
    if (!reader) return null;
    const r = await reader.read(bbox, signal);
    this.lastRead = r.detail;
    return r.features;
  }
}

/** A G-NAF column name as a label: ADDRESS_DETAIL_PID to "Address detail PID". */
export function columnLabel(c: string): string {
  const s = c.toLowerCase().split("_").map((w) => (["pid", "mb", "gnaf"].includes(w) ? w.toUpperCase() : w)).join(" ");
  return s[0].toUpperCase() + s.slice(1);
}

/** Most candidate rows read for one view; past it the view is too large for address points. */
export const POINT_LIMIT = 250000;

/** Points of gnaf/points.parquet in a box: fid, x and y in the geokey (Z) order of gnaf.sop.parquet,
 *  in row groups of 4,096 rows. Row groups are pruned by their x and y statistics, read whole and kept,
 *  so a pan reads only the row groups it has not seen.
 *  gnaf.sop.parquet itself has pages of 24,576 rows, and reading it this way took 2 to 3 times the
 *  bytes for the same views (README, "Map reads"). */
class PointReader {
  private groups: { start: number; end: number; xmin: number; xmax: number; ymin: number; ymax: number }[];
  constructor(private file: AsyncBuffer, private md: FileMetaData) {
    let start = 0;
    this.groups = md.row_groups.map((rg) => {
      const st = (name: string, w: "min_value" | "max_value") => Number(rg.columns.find((c) => c.meta_data?.path_in_schema[0] === name)?.meta_data?.statistics?.[w]);
      const n = Number(rg.num_rows);
      const g = { start, end: start + n, xmin: st("x", "min_value"), xmax: st("x", "max_value"), ymin: st("y", "min_value"), ymax: st("y", "max_value") };
      start += n;
      return g;
    });
  }

  /** Decoded row groups (fid, x, y), kept while the page lives, up to about 2 million points. */
  private cache = new Map<number, Promise<Float64Array>>();
  private cachedRows = 0;

  private group(i: number): Promise<Float64Array> {
    let p = this.cache.get(i);
    if (p) return p;
    const g = this.groups[i];
    p = parquetReadObjects({ file: this.file, metadata: this.md, columns: ["fid", "x", "y"], rowStart: g.start, rowEnd: g.end, compressors }).then((rows) => {
      const a = new Float64Array(rows.length * 3);
      let k = 0;
      for (const r of rows as { fid: number | bigint; x: number; y: number }[]) {
        a[k++] = Number(r.fid);
        a[k++] = r.x;
        a[k++] = r.y;
      }
      return a;
    });
    p.catch(() => this.cache.delete(i));
    this.cache.set(i, p);
    this.cachedRows += g.end - g.start;
    while (this.cachedRows > 2_000_000 && this.cache.size > 1) {
      const first = this.cache.keys().next().value!;
      this.cache.delete(first);
      this.cachedRows -= this.groups[first].end - this.groups[first].start;
    }
    return p;
  }

  async read(b: BBox, signal: AbortSignal): Promise<{ features: GeoJSON.Feature[] | null; detail: Record<string, number> }> {
    const want: number[] = [];
    let candidates = 0, cached = 0;
    this.groups.forEach((g, i) => {
      if (g.xmax < b.xmin || g.xmin > b.xmax || g.ymax < b.ymin || g.ymin > b.ymax) return;
      want.push(i);
      candidates += g.end - g.start;
      if (this.cache.has(i)) cached++;
    });
    const detail = { rowGroups: want.length, rowGroupsCached: cached, candidates };
    if (candidates > POINT_LIMIT) return { features: null, detail };
    const parts = await Promise.all(want.map((i) => this.group(i)));
    signal.throwIfAborted();
    const features: GeoJSON.Feature[] = [];
    for (const a of parts) {
      for (let k = 0; k < a.length; k += 3) {
        const x = a[k + 1], y = a[k + 2];
        if (x >= b.xmin && x <= b.xmax && y >= b.ymin && y <= b.ymax) features.push({ type: "Feature", id: a[k], properties: {}, geometry: { type: "Point", coordinates: [x, y] } });
      }
    }
    return { features, detail };
  }
}
