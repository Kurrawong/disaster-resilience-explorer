// The study-focused layout (package dr-study-layout): the studies kept in this browser, the place
// kinds the map can show and count inside a study area, and the series regions can be coloured by.
import type { StudyInput } from "./study.ts";

const PLC = "https://example.org/asgs/places/def#";

/** A study kept in this browser's localStorage: a hazard area by stem, or any other area by geometry. */
export interface SavedStudy { id: string; name: string; stem?: string; geometry?: StudyInput["geometry"]; at: number }

const KEY = "area-brief.studies";
const MAX = 12;

export function loadStudies(): SavedStudy[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedStudy[]).filter((s) => s.id && s.name); } catch { return []; }
}

/** Keep a study at the top of the list; the same area again replaces its entry. */
export function keepStudy(input: StudyInput, stem: string | null): SavedStudy[] {
  const id = stem ? `stem:${stem}` : `geo:${hash(JSON.stringify(input.geometry))}`;
  const entry: SavedStudy = { id, name: input.name, at: Date.now(), ...(stem ? { stem } : { geometry: input.geometry }) };
  const list = [entry, ...loadStudies().filter((s) => s.id !== id)].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full or blocked: the list stays as it was */ }
  return list;
}

export function forgetStudy(id: string): SavedStudy[] {
  void dropGraph(id);
  const list = loadStudies().filter((s) => s.id !== id);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* as above */ }
  return list;
}

export const studyId = (input: StudyInput, stem: string | null) => (stem ? `stem:${stem}` : `geo:${hash(JSON.stringify(input.geometry))}`);

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** A hazard area in pattern/study/areas/index.json. */
/** Fetch options for the hazard area files (areas/): ask the server each time. Until 2026-12-09 the
 *  demo server sent them as immutable for a year, and a browser that kept such a copy of
 *  areas/index.json never saw a hazard added since, nor its travel times. no-cache revalidates even
 *  an entry marked immutable. */
export const AREAS_FETCH: RequestInit = { cache: "no-cache" };

export interface HazardArea { stem: string; name: string; hazard?: string; damage?: string; sitreps?: string }

/** The damage statuses of the ACT Government's 2003_Bushfire_Data, by severity, with the map colour
 *  and the short label of each. A block with several statuses is drawn as its most severe. */
export const DAMAGE = [
  { status: "uninhabitable", label: "Uninhabitable", color: "#b3261e" },
  { status: "habitable primary dwelling damage", label: "Dwelling damaged", color: "#e0702e" },
  { status: "habitable outbuilding damage", label: "Outbuilding damaged", color: "#e3b23c" },
  { status: "property redevelopment", label: "Property redevelopment", color: "#8a8580" },
];

/** Places the map can show and the counts card counts inside a study area. */
export const PLACE_KINDS = [
  { k: "aged", cls: `${PLC}AgedCareService`, plural: "Aged care services", c: "--b3" },
  { k: "schools", cls: `${PLC}School`, plural: "Schools", c: "--b2" },
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number]["k"];

export interface PlacePoint { iri: string; xy: [number, number] }

/** POINT(lon lat) as [lon, lat]. */
export function pointOf(wkt: string): [number, number] | null {
  const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(wkt);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Is the point inside the polygon or multipolygon (even-odd rule on every ring)? */
export function inside(xy: [number, number], g: StudyInput["geometry"]): boolean {
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return polys.some((rings) => {
    let c = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > xy[1] !== yj > xy[1] && xy[0] < ((xj - xi) * (xy[1] - yi)) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  });
}

/** Series of the statistics catalogue that regions can be coloured by (dataset key | column). */
export const COLOUR_BY = [
  { id: "census2021-persons|all.persons", label: "Persons" },
  { id: "census2021-assistance|assistance_all.persons", label: "Need assistance" },
  { id: "seifa-2021|seifa_IRSD.seifa-decile", label: "IRSD decile" },
];

export function csv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(",")).join("\n") + "\n";
}

/** A study's graph kept in this browser's IndexedDB, by the study's id (studyId): the area's named
 *  graph and the rule set's graph (<area>/inferred) as N-Triples, the sqlib links of its steps, and
 *  the sqlib environment it ran in. */
export interface SavedGraph { area: string; nt: string; inferred?: string; links: [string, { query?: string; rules?: string }][]; env: string; at: number }

const DB = "area-brief", GRAPHS = "graphs";
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(GRAPHS);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const s = (await db()).transaction(GRAPHS, mode).objectStore(GRAPHS);
  return new Promise((ok, fail) => { const r = f(s); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
}

/** Each call fails quietly: with IndexedDB blocked or full, a study runs as if nothing were kept. */
export const saveGraph = (id: string, g: SavedGraph) => tx("readwrite", (s) => s.put(g, id)).catch(() => undefined);
export const loadGraph = (id: string) => tx<SavedGraph | undefined>("readonly", (s) => s.get(id)).catch(() => undefined);
export const dropGraph = (id: string) => tx("readwrite", (s) => s.delete(id)).catch(() => undefined);
