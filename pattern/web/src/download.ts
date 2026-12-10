// Full-resolution polygons of a set of hits, read from the release's <layer>.parquet download
// file (pattern/build/scripts/downloads.py). Row i of that file holds fid i, and its row groups
// hold 1,000 rows, so the reader fetches only the row groups that hold a hit. hyparquet decodes
// the GeoParquet WKB column to GeoJSON geometry. No map SDK here, so another client can reuse it.
import { asyncBufferFromUrl, cachedAsyncBuffer, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import type { IdSet } from "./id-set.ts";

export interface DownloadProgress {
  groupsDone: number;
  groups: number;
  features: number;
}

/** Row ranges [start, end) to read: one per row group that holds a hit, cut to the first and last hit in it. */
export function rowRanges(groupRows: number[], ids: IdSet): [number, number][] {
  const out: [number, number][] = [];
  let g = 0, gStart = 0;
  for (let i = 0; i < ids.runs.length; i += 2) {
    let a = ids.runs[i];
    const b = ids.runs[i + 1] + 1;
    while (a < b && g < groupRows.length) {
      const gEnd = gStart + groupRows[g];
      if (a >= gEnd) {
        gStart = gEnd;
        g++;
        continue;
      }
      const end = Math.min(b, gEnd);
      const last = out[out.length - 1];
      if (last && last[1] > gStart) last[1] = end; // same row group as the last range
      else out.push([a, end]);
      a = end;
    }
  }
  return out;
}

/**
 * A GeoJSON FeatureCollection of the hits, as a Blob built from one string per feature (a set of
 * 60,000 SA1s is several hundred MB of text, more than one string can hold in some browsers).
 * Properties: fid, code, label, parent. Coordinates are GDA2020 lon/lat (EPSG:7844), as in the
 * source; RFC 7946 readers take them as WGS84, which differs by under 2 m.
 */
export async function downloadGeoJson(url: string, ids: IdSet, onProgress?: (p: DownloadProgress) => void): Promise<Blob> {
  const file = cachedAsyncBuffer(await asyncBufferFromUrl({ url }));
  const metadata = await parquetMetadataAsync(file);
  const ranges = rowRanges(metadata.row_groups.map((g) => Number(g.num_rows)), ids);
  const parts: string[] = ['{"type":"FeatureCollection","features":[\n'];
  let n = 0;
  for (let r = 0; r < ranges.length; r++) {
    const [rowStart, rowEnd] = ranges[r];
    const rows = await parquetReadObjects({ file, metadata, rowStart, rowEnd, columns: ["fid", "code", "label", "parent", "geometry"] });
    for (const row of rows) {
      const fid = Number(row.fid);
      if (!ids.has(fid)) continue;
      const properties = { fid, code: row.code, label: row.label, parent: row.parent };
      parts.push((n ? ",\n" : "") + JSON.stringify({ type: "Feature", id: fid, properties, geometry: row.geometry ?? null }));
      n++;
    }
    onProgress?.({ groupsDone: r + 1, groups: ranges.length, features: n });
  }
  parts.push("\n]}\n");
  return new Blob(parts, { type: "application/geo+json" });
}

/** Save a Blob as a file through a temporary link. */
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
