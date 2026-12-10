// What an untiled MapLibre stack keeps between views: the padded box it read and a signature of the
// features it drew, so a pan inside the box needs no read and an unchanged read needs no setData.
// setData makes MapLibre index every feature of the source again (geojson-vt in its worker).
import type { BBox } from "../../../../web/src/search-client.ts";

/** Untiled stacks read this share of the view's width and height beyond each edge, so a short pan needs no read. */
export const READ_PAD = 0.25;

export function padBox(b: BBox, f: number): BBox {
  const dx = (b.xmax - b.xmin) * f, dy = (b.ymax - b.ymin) * f;
  return { xmin: Math.max(-180, b.xmin - dx), ymin: Math.max(-90, b.ymin - dy), xmax: Math.min(180, b.xmax + dx), ymax: Math.min(90, b.ymax + dy) };
}

export function contains(outer: BBox, inner: BBox): boolean {
  return inner.xmin >= outer.xmin && inner.xmax <= outer.xmax && inner.ymin >= outer.ymin && inner.ymax <= outer.ymax;
}

/** Count and FNV-1a hash of the feature ids, in order: equal for the same read. */
export function fidSig(features: { id?: string | number }[]): string {
  let h = 0x811c9dc5;
  for (const f of features) {
    h ^= Number(f.id) | 0;
    h = Math.imul(h, 0x01000193);
  }
  return `${features.length}:${(h >>> 0).toString(16)}`;
}
