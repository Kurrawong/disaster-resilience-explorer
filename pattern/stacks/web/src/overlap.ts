// The geometry and parsing behind What's here for a drawn area (decision
// drawn-area-whats-here-async-share): the share of a region's area inside the drawn shape, and the SA1
// shares of the stored query area-weights. No browser APIs, so node --test runs it.

export type Ring = [number, number][];
/** A polygon as rings: the outer ring, then its holes. */
export type Poly = Ring[];

export const polysOf = (g: { type: "Polygon"; coordinates: Ring[] } | { type: "MultiPolygon"; coordinates: Ring[][] }): Poly[] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

/** Edges as flat x1, y1, x2, y2 quadruples, and the box round them. */
function edges(polys: Poly[]) {
  let n = 0;
  for (const p of polys) for (const r of p) n += r.length;
  const e = new Float64Array(n * 4);
  let k = 0, xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  for (const p of polys) for (const r of p) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      e[k++] = a[0]; e[k++] = a[1]; e[k++] = b[0]; e[k++] = b[1];
      if (a[0] < xmin) xmin = a[0]; if (a[0] > xmax) xmax = a[0];
      if (a[1] < ymin) ymin = a[1]; if (a[1] > ymax) ymax = a[1];
    }
  }
  return { e, xmin, ymin, xmax, ymax };
}

/** Where the edges cross the line y, sorted: by the even-odd rule, pairs of them bound the inside. */
function crossings(e: Float64Array, y: number): number[] {
  const xs: number[] = [];
  for (let k = 0; k < e.length; k += 4) {
    const y1 = e[k + 1], y2 = e[k + 3];
    if ((y1 > y) !== (y2 > y)) xs.push(e[k] + ((y - y1) * (e[k + 2] - e[k])) / (y2 - y1));
  }
  return xs.sort((a, b) => a - b);
}

/** Length of the inside along one line, and of the part of it also inside the other set. */
function overlap(a: number[], b: number[]): [number, number] {
  let len = 0, both = 0, j = 0;
  for (let i = 0; i + 1 < a.length; i += 2) {
    const a0 = a[i], a1 = a[i + 1];
    len += a1 - a0;
    while (j + 1 < b.length && b[j + 1] <= a0) j += 2;
    for (let m = j; m + 1 < b.length && b[m] < a1; m += 2) both += Math.max(0, Math.min(a1, b[m + 1]) - Math.max(a0, b[m]));
  }
  return [len, both];
}

/** The share of a region's area inside a drawn area, by `lines` horizontal scanlines over the region,
 *  each weighted by cos(latitude) so the result is an area share on the ground. Exact along each line,
 *  so the error comes from the line spacing only: under 1% for 400 lines on the shapes tried. */
export function areaShare(region: Poly[], area: Poly[], lines = 400): number {
  const r = edges(region), a = edges(area);
  if (r.xmax < a.xmin || r.xmin > a.xmax || r.ymax < a.ymin || r.ymin > a.ymax || r.ymax <= r.ymin) return 0;
  const dy = (r.ymax - r.ymin) / lines;
  let total = 0, inside = 0;
  for (let i = 0; i < lines; i++) {
    const y = r.ymin + (i + 0.5) * dy, w = Math.cos((y * Math.PI) / 180);
    const rx = crossings(r.e, y);
    if (!rx.length) continue;
    const ax = y < a.ymin || y > a.ymax ? [] : crossings(a.e, y);
    const [len, both] = overlap(rx, ax);
    total += len * w;
    inside += both * w;
  }
  return total > 0 ? Math.min(1, inside / total) : 0;
}

/** How a region lies against the drawn area, as its panel's tag says it. */
export function insideTag(share: number | null | undefined): string | null {
  if (share == null) return null;
  if (share >= 0.995) return "inside area";
  if (share <= 0.005) return "outside area";
  return `partly inside area (${Math.max(1, Math.min(99, Math.round(share * 100)))}%)`;
}

const STUDY = "https://example.org/asgs/study/def#";

/** One Ed3 SA1 of the area-weights result: its share of persons inside the area, with the low and high bounds. */
export interface ShareRow { sa1: string; share: number; low: number; high: number; persons: number }

/** The study:RegionShare rows of area-weights' N-Triples. */
export function parseShares(nt: string): ShareRow[] {
  const by = new Map<string, Partial<ShareRow>>();
  const re = /^<([^>]+)> <([^>]+)> (?:<([^>]+)>|"([^"]*)"(?:\^\^<[^>]+>)?) \.$/gm;
  for (let m; (m = re.exec(nt));) {
    const [, s, p, o, v] = m;
    if (!p.startsWith(STUDY)) continue;
    const row = by.get(s) ?? by.set(s, {}).get(s)!;
    const k = p.slice(STUDY.length);
    if (k === "region") row.sa1 = o;
    else if (k === "share") row.share = Number(v);
    else if (k === "shareLow") row.low = Number(v);
    else if (k === "shareHigh") row.high = Number(v);
    else if (k === "meshBlockPersons") row.persons = Number(v);
  }
  return [...by.values()].filter((r): r is ShareRow => !!r.sa1 && r.share != null)
    .map((r) => ({ ...r, low: r.low ?? r.share, high: r.high ?? r.share, persons: r.persons ?? 0 }));
}

/** The Ed3 SA2 an Ed3 SA1 lies in: ABS SA1 codes are their SA2's nine digits and two more. */
export const sa2Of = (sa1: string) => sa1.replace(/\/ed3\/sa1\/(\d{9})\d{2}$/, "/ed3/sa2/$1");

/** Per Ed3 SA2: its Mesh Block persons and the persons the weights put inside the area, most inside first. */
export function bySa2(rows: ShareRow[]): { sa2: string; persons: number; inside: number }[] {
  const m = new Map<string, { sa2: string; persons: number; inside: number }>();
  for (const r of rows) {
    const k = sa2Of(r.sa1);
    const x = m.get(k) ?? m.set(k, { sa2: k, persons: 0, inside: 0 }).get(k)!;
    x.persons += r.persons;
    x.inside += r.persons * r.share;
  }
  return [...m.values()].filter((x) => x.inside > 0.5).sort((a, b) => b.inside - a.inside);
}

