// The map engines the strip can pick. Both read the release's SOP files (decision
// lock-maplibre-sop). The MVT, MLT, GeoParquet and FlatGeobuf stacks are in git history. ArcGIS
// is in the page only when it is built with ARCGIS=1 (decision arcgis-optional-build).
export type Engine = "arcgis" | "maplibre";

export interface Stack {
  engine: Engine;
  origin: string;
}

export const ENGINES: { id: Engine; label: string }[] = [
  { id: "maplibre", label: "MapLibre GL" },
  ...(__ARCGIS__ ? [{ id: "arcgis" as const, label: "ArcGIS Maps SDK" }] : []),
];

export function stackLabel(s: Stack): string {
  return `${ENGINES.find((x) => x.id === s.engine)!.label}, SOP Parquet, ${s.origin}`;
}

/** Where the files come from. The server writes origins.json; "local" is always there. */
export interface Origin {
  id: string;
  label: string;
  /** Release directory, stack files directory and KG base: page-relative paths or URLs. */
  data: string;
  stacks: string;
  api: string;
}

export async function loadOrigins(): Promise<Origin[]> {
  try {
    const r = await fetch("./origins.json", { cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as Origin[];
      if (Array.isArray(j) && j.length) return j;
    }
  } catch { /* none */ }
  return [{ id: "local", label: "Local", data: "./data/", stacks: "./stacks/", api: "./api" }];
}
