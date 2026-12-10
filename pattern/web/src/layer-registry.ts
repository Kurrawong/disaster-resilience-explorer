// Which files to draw for each ASGS level, and at which scales. Built from the release's
// manifest.json. No map SDK here, so another client (MapLibre) can reuse it.

export const LEVELS = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1", "mb"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<string, string> = {
  aus: "Australia", ste: "State", gccsa: "Capital city area", sa4: "SA4", sa3: "SA3", sa2: "SA2", sa1: "SA1", mb: "Mesh Block",
};

export interface CellFile {
  res: number;
  url: string;
}

export interface LayerSpec {
  id: string;
  label: string;
  url: string;
  file: string;
  bytes: number | null;
  features: number | null;
  extent: [number, number, number, number] | null;
  /** Detail is drawn at scales larger than this (1:minScale and closer). 0 means always. */
  minScale: number;
  /** Per-layer cell overviews (cell, res, count), drawn below minScale. */
  overviews: CellFile[];
  /** Full-resolution polygons in fid order (<layer>.parquet), or null when the release has none. */
  download: string | null;
}

export interface Registry {
  release: string;
  layers: LayerSpec[];
  /** All cells of each resolution, no count: the canvas for search counts. */
  cells: CellFile[];
  byId(id: string): LayerSpec | undefined;
}

/**
 * Smallest scale at which a level's detail is drawn. A full-country view of Australia in a
 * 1,280 px window is about 1:20,000,000. Levels with few features draw at every scale; dense
 * levels hand over to their cell overview below the threshold.
 */
export const DETAIL_MIN_SCALE: Record<string, number> = {
  aus: 0, ste: 0, gccsa: 0, sa4: 0, sa3: 0, sa2: 0, sa1: 2_000_000, mb: 500_000,
};

interface ManifestLayer {
  file: string;
  features?: number;
  featuresWithGeometry?: number;
  extent?: [number, number, number, number];
  cellOverviews?: Record<string, string>;
  download?: string | null;
}

interface Manifest {
  release?: string;
  layers?: Record<string, ManifestLayer>;
  cells?: Record<string, { file: string; cells?: number }>;
  files?: { path: string; bytes?: number }[];
}

/** From the release's manifest.json (pattern/build): layers, their cell overviews, all-cells files. */
export function registryFromManifest(manifest: Manifest, base: string): Registry {
  const url = (p: string) => new URL(p.replace(/^.*\//, ""), base).href;
  const bytes = new Map((manifest.files ?? []).map((f) => [f.path.replace(/^.*\//, ""), f.bytes ?? null]));
  const layers: LayerSpec[] = [];
  for (const lvl of LEVELS) {
    const m = manifest.layers?.[lvl];
    if (!m) continue;
    const overviews = Object.entries(m.cellOverviews ?? {})
      .map(([res, file]) => ({ res: Number(res), url: url(file) }))
      .sort((a, b) => a.res - b.res);
    layers.push({
      id: lvl, label: LEVEL_LABELS[lvl], url: url(m.file), file: m.file, bytes: bytes.get(m.file) ?? null,
      features: m.featuresWithGeometry ?? m.features ?? null, extent: m.extent ?? null,
      minScale: DETAIL_MIN_SCALE[lvl], overviews, download: m.download ? url(m.download) : null,
    });
  }
  const cells = Object.entries(manifest.cells ?? {})
    .map(([res, c]) => ({ res: Number(res), url: url(c.file) }))
    .sort((a, b) => a.res - b.res);
  return { release: manifest.release ?? "", layers, cells, byId: (id) => layers.find((l) => l.id === id) };
}

/** Approximate edge of an rHEALPix (N=3) cell on WGS84, in metres: a cube face is about 9,220 km. */
export function cellEdgeMetres(res: number): number {
  return 9_220_000 / 3 ** res;
}

/**
 * The cell resolution for a view: the finest available whose cells are at least `minPx` pixels
 * across, so the grid stays readable and the count of cells stays in the low thousands.
 */
export function cellResForView(metresPerPixel: number, available: number[], minPx = 6): number {
  const ok = available.filter((r) => cellEdgeMetres(r) / metresPerPixel >= minPx);
  return ok.length ? Math.max(...ok) : Math.min(...available);
}
