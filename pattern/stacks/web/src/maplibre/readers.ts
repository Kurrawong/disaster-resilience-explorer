// The viewport reader of the MapLibre map: the features of one layer that a box touches, from the
// release's <layer>.sop.parquet with Esri's reader (vendor/sop: XZ page pruning, one
// pre-simplified LOD column), as GeoJSON features whose id is the fid.
import type { BBox } from "../../../../web/src/search-client.ts";
import { Query } from "../vendor/sop/Query.ts";

export interface ReadResult {
  features: GeoJSON.Feature[];
  /** What the reader pruned to, for the strip's tooltip and the measurement. */
  detail: Record<string, number | string>;
}

export interface ViewportReader {
  read(bbox: BBox, zoom: number, signal: AbortSignal): Promise<ReadResult>;
}

export class SopReader implements ViewportReader {
  private q: Query;
  constructor(url: string, bytes: number) {
    this.q = new Query(url, bytes);
  }
  async read(bbox: BBox, zoom: number, signal: AbortSignal): Promise<ReadResult> {
    const meta = await this.q.loadMetadata(signal);
    const e = meta.fullExtent;
    const ext = { xmin: Math.max(bbox.xmin, e.xmin), ymin: Math.max(bbox.ymin, e.ymin), xmax: Math.min(bbox.xmax, e.xmax), ymax: Math.min(bbox.ymax, e.ymax) };
    if (ext.xmin >= ext.xmax || ext.ymin >= ext.ymax) return { features: [], detail: { lod: -1 } };
    const r = await this.q.execute({ queryExtents: [ext], sourceResolution: 360 / (512 * 2 ** zoom), signal });
    return { features: r.featureCollection.features as unknown as GeoJSON.Feature[], detail: { lod: r.lod, limit: r.featureLimitReached ? 1 : 0 } };
  }
}
