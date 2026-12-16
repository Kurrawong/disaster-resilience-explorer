// The study-area workbook (package dr-study-area-panel): a drawn shape, a region's polygon or a radius
// round an address becomes a study area, the
// workbook steps run against it, and the area, its steps and their results are kept as RDF in an
// Oxigraph store in the page (decision dr-study-graph-in-browser).
//
// - Weights: the stored query area-weights (pattern/kg/queries/area-weights.rq) runs on the KG with
//   the shape as WKT; its N-Triples go into the area's named graph. A hazard area whose graph the KG
//   stores (stored query study-area-of-source, written by the sqlib etl job
//   pattern/study/jobs/area-weights.json at build time) skips it.
// - Steps: the stored queries area-counts, area-age-bands and area-seifa-deciles of library
//   asgs-pattern run on the KG through /api/execute, with the area's SA1 shares as their argument.
// - Record: the stored updates of library asgs-study (pattern/study/queries) write each step as a
//   prov:Activity with the query version it ran, and each result row, into the area's graph; the
//   page runs them with @sparql-query-lib/runtime on the Oxigraph store.
// - Priority SA1s: the stored query area-priority-facts gives the area's SA1 shares, state
//   percentiles and adjacency; the sqlib rule set priority (pattern/study/rules/priority.srl) flags
//   priority SA1s and clusters them, and its inferences go into the area's graph (package
//   dr-srl-priority-clusters).
// - Export: a one-page brief read back from the graph by study-results, and the whole store as TriG.
import type { Shape } from "./adapter.ts";
import { queryLink, ruleSetLink, type Arg } from "./sqlibui.ts";
import { AREAS_FETCH, loadGraph, saveGraph } from "./studyui.ts";
import { Situation, SIT, lonLat, scenarioIri, scenarioOf, type DeriveReport, type Env } from "./situation.ts";
import type { TravelData } from "./travel.ts";

type Term = { type: "uri" | "literal" | "bnode"; value: string; datatype?: string; "xml:lang"?: string };
type Binding = Record<string, Term>;
type Results = { head: { vars: string[] }; results: { bindings: Binding[] } };
type Row = Record<string, string>;
interface Lib {
  query(name: string): { select(p: { arguments?: unknown[] }): Promise<Results> };
  update(name: string): { run(p: { arguments?: unknown[] }): Promise<void> };
}
interface OxStore {
  load(input: string, o: { format: string; to_graph_name?: unknown }): void;
  dump(o: { format: string; from_graph_name?: unknown }): string;
  size: number;
}

const XSD = "http://www.w3.org/2001/XMLSchema#";
export const DS = "https://example.org/asgs/stat/dataset/";
const STUDY_LIBRARY = "urn:asgs-pattern:library:study";
/** The sqlib environment the page runs the study library in: ?env=<name>, else the build's
 *  SQLIB_ENV ("prod" for the deployed demo), else each entity's current version. The server
 *  resolves the KG queries in its own SQLIB_DEFAULT_ENVIRONMENT. */
const SQLIB_ENV = new URLSearchParams(location.search).get("env") ?? __SQLIB_ENV__;
const KG_BACKEND = "urn:asgs-pattern:backend:fuseki";
const KG_QUERY = (name: string) => `urn:asgs-pattern:query:${name}`;
const AREA = /^<([^>]+)> <http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#type> <https:\/\/example\.org\/asgs\/study\/def#StudyArea> \.$/m;
/** The KG query that gives a drawn area its SA1 shares (pattern/kg/queries/area-weights.rq). */
const WEIGHTS = "area-weights";
/** A hazard area's stored weights come from this sqlib etl job. */
const JOB = "pattern/study/jobs/area-weights.json";
const REPO = "https://github.com/Kurrawong/disaster-resilience-explorer";
const IRSD = "https://example.org/asgs/class/seifa/IRSD";
export const ASSIST_ALL = "https://example.org/asgs/class/assistance/all";
const CLS_HEALTH = "https://example.org/asgs/class/health/";
/** The KG datasets each profile query reads, for the provenance panel. */
const TOOL_KG: Record<string, string[]> = {
  "area-counts": [DS + "census2021-persons", DS + "census2021-assistance", DS + "census2021-language-english"],
  "area-age-bands": [DS + "census2021-age"],
  "area-seifa-deciles": [DS + "seifa-2021", DS + "census2021-persons"],
  "area-health-conditions": [DS + "census2021-health-conditions"],
};
/** A time as the panel shows it: 3 Feb 2011, 06:00 in the browser's time zone. */
const when = (s: string) => new Date(s).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
/** A date as a datetime-local input's value, in the browser's time zone. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

/** The study panel's tabs; Updates holds the sitreps (vocabulary situation:Sitrep). */
type StudyTab = "demo" | "priority" | "situation";
const STUDY_TABS: { k: StudyTab; label: string; tip: string }[] = [
  { k: "situation", label: "Situation", tip: "Facts reported during the event: evacuation centres, headcounts and road closures, by time" },
  { k: "priority", label: "Priority areas", tip: "SA1s with high shares of older people, people who need assistance or speak English not well" },
  { k: "demo", label: "Demographics", tip: "Who lives in the area: Census 2021 counts and SEIFA" },
];

/** What the map draws of the shown sitrep. */
export interface SituationMap {
  centres: { key: string; n: number; name: string; at: [number, number]; over: boolean; on: boolean }[];
  catchment: string[];
  isolated: string[];
}

export const iri = (value: string): Term => ({ type: "uri", value });
export const lit = (value: string | number, type?: string): Term => ({ type: "literal", value: String(value), ...(type ? { datatype: XSD + type } : {}) });
export const table = (vars: string[], rows: (Term | undefined)[][]) => ({
  head: { vars },
  results: { bindings: rows.map((r) => Object.fromEntries(vars.map((v, i) => [v, r[i]]).filter(([, t]) => t))) },
});
/** Run a stored query of library asgs-pattern on the KG through sqlib's /api/execute: the response, and
 *  the query version sqlib resolved (x-resolved-target). */
export async function executeKg(api: string, tool: string, args: unknown[], accept: string): Promise<{ res: Response; text: string; target: string }> {
  const res = await fetch(`${api}/execute`, {
    method: "POST",
    headers: { "content-type": "application/json", accept },
    body: JSON.stringify({ targetId: KG_QUERY(tool), backendId: KG_BACKEND, arguments: args }),
  });
  const text = await res.text();
  return { res, text, target: res.headers.get("x-resolved-target") ?? KG_QUERY(tool) };
}

/** The argument of the stored query area-weights: the polygon as WKT, and the area's name. */
export const weightsArgs = (g: StudyInput["geometry"], name: string) => [table(["wkt", "name"], [[lit(toWkt(g)), lit(name)]])];

const plain = (r: Binding): Row => Object.fromEntries(Object.entries(r).map(([k, t]) => [k, t.value]));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fmt = (n: number) => Math.round(n).toLocaleString("en-AU");
/** A count in at most four characters: 950, 9.5k, 95k, 1.2M. */
const short = (n: number) => (n < 1000 ? String(Math.round(n)) : n < 1e4 ? `${(n / 1e3).toFixed(1)}k` : n < 1e6 ? `${Math.round(n / 1e3)}k` : `${(n / 1e6).toFixed(1)}M`);
const tail = (s: string) => s.replace(/^.*[/#:]/, "");

export interface StudyStep {
  key: string;
  title: string;
  /** The stored query of library asgs-pattern it runs, with its arguments beyond the SA1 shares. */
  tool?: string;
  args?: unknown[];
  /** The rule set of library asgs-study it runs on the facts of the stored query `tool`. */
  rules?: string;
}

export const STEPS: StudyStep[] = [
  { key: "weights", title: "Mesh Block weights" },
  { key: "persons", title: "Persons", tool: "area-counts", args: [table(["dataset"], [[iri(DS + "census2021-persons")]])] },
  { key: "age", title: "Older people", tool: "area-age-bands" },
  { key: "assistance", title: "Need for assistance", tool: "area-counts", args: [table(["dataset"], [[iri(DS + "census2021-assistance")]])] },
  { key: "english", title: "English not well or not at all", tool: "area-counts", args: [table(["dataset"], [[iri(DS + "census2021-language-english")]])] },
  { key: "health", title: "Long-term health conditions", tool: "area-health-conditions" },
  { key: "seifa", title: "Persons by IRSD decile", tool: "area-seifa-deciles", args: [table(["index"], [[iri(IRSD)]])] },
  { key: "priority", title: "Priority SA1s", tool: "area-priority-facts", rules: "priority" },
];

/** The measures a priority SA1 is flagged for, by the IRI the rules write. */
const MEASURES: Record<string, string> = {
  "https://example.org/asgs/study/def#aged75": "75+",
  "https://example.org/asgs/study/def#needAssistance": "Assistance",
  "https://example.org/asgs/study/def#englishNotWell": "English",
};

/** The columns a result row may carry: those of the three step queries, as study-record-results takes them. */
const RESULT_VARS = ["dataset", "item", "measure", "band", "index", "decile", "total", "estimate", "low", "high", "regions"];

/** The shape as a GeoJSON polygon ring (a radius as a 72-gon on the sphere). */
export function shapeRing(s: Shape): [number, number][] {
  if (s.kind === "poly") {
    const r = s.ring.slice();
    const [a, z] = [r[0], r[r.length - 1]];
    if (a[0] !== z[0] || a[1] !== z[1]) r.push(a);
    return r;
  }
  if (s.kind === "box") {
    const b = s.bbox;
    return [[b.xmin, b.ymin], [b.xmax, b.ymin], [b.xmax, b.ymax], [b.xmin, b.ymax], [b.xmin, b.ymin]];
  }
  const [lon, lat] = s.center;
  const d = s.radiusKm / 6371.0088, φ1 = (lat * Math.PI) / 180, λ1 = (lon * Math.PI) / 180;
  const ring: [number, number][] = [];
  for (let i = 0; i <= 72; i++) {
    const θ = (2 * Math.PI * (i % 72)) / 72;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
    ring.push([Number(((λ2 * 180) / Math.PI).toFixed(6)), Number(((φ2 * 180) / Math.PI).toFixed(6))]);
  }
  return ring;
}

export function shapeName(s: Shape): string {
  return s.kind === "radius" ? `Drawn radius, ${s.radiusKm.toFixed(1)} km` : s.kind === "poly" ? "Drawn polygon" : "Drawn box";
}

/** What a study starts from: a name and a polygon, drawn or taken from a region or an address. */
export interface StudyInput {
  name: string;
  geometry: { type: "Polygon"; coordinates: [number, number][][] } | { type: "MultiPolygon"; coordinates: [number, number][][][] };
  /** The entity the polygon was derived from, such as a buffered cyclone track, with its description as N-Triples. */
  source?: { iri: string; nt: string; label: string };
}

/** A hazard area from pattern/study/areas (served at ./areas/): <stem>.geojson, whose feature names the
 *  hazard IRI, and <stem>.nt, the hazard's PROV description (package dr-demo-hazard-area). */
export async function fromHazard(stem: string): Promise<StudyInput> {
  const safe = stem.replace(/[^a-z0-9-]/gi, "");
  const [g, nt] = await Promise.all([fetch(`./areas/${safe}.geojson`, AREAS_FETCH), fetch(`./areas/${safe}.nt`, AREAS_FETCH)]);
  if (!g.ok) throw new Error(`area ${safe}: ${g.status}`);
  const f = ((await g.json()) as { features: { properties: { name?: string; hazard?: string }; geometry: StudyInput["geometry"] }[] }).features[0];
  const hazard = f.properties.hazard;
  if (!hazard || !nt.ok) return { name: f.properties.name ?? safe, geometry: f.geometry };
  const text = await nt.text();
  // The panel names the dataset the hazard was derived from, by its dcterms:title in the N-Triples.
  const origin = new RegExp(`^<${hazard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}> <http://www\\.w3\\.org/ns/prov#wasDerivedFrom> <([^>]+)> \\.$`, "m").exec(text)?.[1];
  const title = origin ? new RegExp(`^<${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}> <http://purl\\.org/dc/terms/title> "([^"]*)"`, "m").exec(text)?.[1] : undefined;
  return { name: f.properties.name ?? safe, geometry: f.geometry, source: { iri: hazard, nt: text, label: title ?? origin ?? hazard } };
}

export const fromShape = (s: Shape, name = shapeName(s)): StudyInput => ({ name, geometry: { type: "Polygon", coordinates: [shapeRing(s)] } });

/** A radius round a point, for a study area from an address (package dr-search-to-study-area, S1). */
export const fromPoint = (name: string, center: [number, number], radiusKm: number): StudyInput =>
  fromShape({ kind: "radius", center, radiusKm, bbox: { xmin: center[0], ymin: center[1], xmax: center[0], ymax: center[1] } }, name);

/** A region's GeoSPARQL WKT as GeoJSON: POLYGON or MULTIPOLYGON, with the axes swapped where the CRS
 *  IRI names EPSG 7844, 4283 or 4326, whose axis order is latitude first. */
/** GeoJSON Polygon or MultiPolygon as WKT, longitude first and with no CRS, as GeoJSON orders it. */
export function toWkt(g: StudyInput["geometry"]): string {
  const ring = (r: [number, number][]) => `(${r.map(([x, y]) => `${x} ${y}`).join(", ")})`;
  const poly = (p: [number, number][][]) => `(${p.map(ring).join(", ")})`;
  return g.type === "Polygon" ? `POLYGON${poly(g.coordinates)}` : `MULTIPOLYGON(${g.coordinates.map(poly).join(", ")})`;
}

export function fromWkt(name: string, wkt: string): StudyInput | null {
  const crs = /^\s*<([^>]+)>\s*/.exec(wkt);
  const latFirst = !!crs && /EPSG\/0\/(7844|4283|4326)$/.test(crs[1]);
  const body = wkt.slice(crs ? crs[0].length : 0).trim();
  const ring = (t: string): [number, number][] => t.split(",").map((p) => {
    const [a, b] = p.trim().split(/\s+/).map(Number);
    return latFirst ? [b, a] : [a, b];
  });
  // The text inside the outer brackets: "(r1),(r2)" for a polygon, "((r1),(r2)),((r3))" for a multipolygon.
  const inner = body.slice(body.indexOf("(") + 1, body.lastIndexOf(")")).trim();
  const rings = (t: string) => t.replace(/^\(+|\)+$/g, "").split(/\)\s*,\s*\(/).map(ring);
  if (/^MULTIPOLYGON/i.test(body)) return { name, geometry: { type: "MultiPolygon", coordinates: inner.split(/\)\s*\)\s*,\s*\(\s*\(/).map(rings) } };
  if (/^POLYGON/i.test(body)) return { name, geometry: { type: "Polygon", coordinates: rings(inner) } };
  return null;
}

/** The outer rings of a study area's polygon. */
const outerRings = (g: StudyInput["geometry"]): [number, number][][] => (g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]));

/** A cluster of adjacent priority SA1s: its number in the panel, its IRI (its member with the smallest IRI), members and persons inside. */
export interface Cluster { n: number; id: string; sa1s: string[]; persons: number; measures: string[] }

/** One box of the provenance panel's derivation or result column. */
export interface TraceStep { title: string; sub?: string; href?: string; kind: "calculated" | "inferred" | "observed"; record: [string, string][];
  /** The IRI the record view describes, from the study store or the KG. */
  iri?: string;
  /** The stored query a step ran: its text and the call's parameters, shown as SPARQL with the
   *  values in its VALUES rows or as the stored template. */
  query?: { text: string; params: Record<string, string> } }
/** Where a figure of the study panel comes from, for the provenance panel. */
export interface Trace {
  /** The figure, such as "Aged 75+", and its value as shown. */
  label: string;
  value: string;
  /** The KG datasets and named graphs the step's query reads (provenance-of finds their files and runs). */
  entities: string[];
  /** Ingest steps the KG holds no run record for: the job file of a graph built outside the releases. */
  ingest: TraceStep[];
  /** A source the study itself starts from, such as a hazard: title, link, licence. */
  source?: { iri: string; title: string; href: string; license?: string; via?: string };
  derivation: TraceStep[];
  result: TraceStep;
}

/** The KG entities each step's query reads. */
const STEP_KG: Record<string, string[]> = {
  persons: [DS + "census2021-persons"],
  age: [DS + "census2021-age"],
  assistance: [DS + "census2021-assistance"],
  english: [DS + "census2021-language-english"],
  health: [DS + "census2021-health-conditions"],
  seifa: [DS + "seifa-2021", DS + "census2021-persons"],
  priority: ["https://example.org/asgs/ed4/graph/priority"],
};

type StepState = { state: "todo" | "run" | "done" | "fail"; ms?: number; error?: string };
/** A query version the steps used: its query, number and where the sqlib API serves it. */
interface Version { iri: string; query: string; number: number | null; url: string }

export interface StudyLabels {
  /** A classification item's name (the page's statistics catalogue). */
  item(iri: string): string | undefined;
}

export class StudyPanel {
  private lib: Promise<{ lib: Lib; store: OxStore; namedNode: (s: string) => unknown }> | null = null;
  private input: StudyInput | null = null;
  private inputKey = "";
  private name = "";
  private area: string | null = null;
  private steps = new Map<string, StepState>();
  private summary: Row | null = null;
  private priority: Row[] = [];
  /** Per step, the sqlib UI links of what it ran: the query with its arguments, and a rule set. */
  private ruleSetIds = new Map<string, string>();
  private links = new Map<string, { query?: string; rules?: string }>();
  private results: Row[] = [];
  private versions = new Map<string, Version>();
  private busy = false;
  /** When the graph shown was kept in IndexedDB, the time it was saved; null after a run. */
  private kept: number | null = null;
  /** The study's id in IndexedDB (studyId), or null to keep nothing. */
  private key: string | null = null;
  /** Cluster IRI to a place name for it, set by setClusterNames. */
  private clusterNames = new Map<string, string>();
  /** The steps list: shown while a run is going or has failed, else as one line until opened. */
  private stepsOpen = false;
  /** The figure picked for the provenance panel, such as "persons", "age:75+", "lang:0", "seifa:3", "cluster:1". */
  private picked: string | null = null;
  /** Sitreps of the open area (situation.ts): the list, the one shown ("as at"), what it shows, the
   *  sitreps derived in this page, the picked centre, and the open form. */
  private sit: Situation | null = null;
  private sitreps: Row[] = [];
  private asAt: string | null = null;
  private sitView: Awaited<ReturnType<Situation["view"]>> | null = null;
  private derived = new Map<string, DeriveReport>();
  private centre: string | null = null;
  private sitForm: "sitrep" | "centre" | null = null;
  private placeAt: [number, number] | null = null;
  private sitBusy = false;
  private sitError = "";
  /** The sqlib UI link of each KG query a sitrep step ran, by step IRI. */
  private sitLinks = new Map<string, string>();

  constructor(private root: HTMLElement, private api: string, private labels: StudyLabels,
    private hooks: { open?: (input: StudyInput) => void; close?: () => void;
      /** The area's priority clusters, numbered from 1 by persons inside, each time they change; [] for none. */
      clusters?: (cs: Cluster[]) => void; zoom?: (c: Cluster) => void;
      /** Show or hide the drawn priority clusters, which the map shows on the Priority areas tab only. */
      showClusters?: (on: boolean) => void;
      /** Move the map to a point (an evacuation centre) or to an SA1 of a sitrep (an isolated SA1). */
      goToPoint?: (at: [number, number]) => void; goToSa1?: (sa1: string) => void;
      /** The figure picked in the panel, for the provenance panel; null when none is. */
      trace?: (t: Trace | null) => void;
      /** The open sitrep's centres, the picked centre's catchment SA1s and the isolated SA1s, for the
       *  map; null for none. */
      situation?: (m: SituationMap | null) => void;
      /** Let the next map click give a point, for a new centre; null cancels. */
      place?: (cb: ((at: [number, number]) => void) | null) => void;
      /** After each render: the slot under the panel's header that holds the places inside the area. */
      rendered?: (slot: HTMLElement) => void;
      /** A hazard study's travel files: the data and its base URL. */
      travel?: (stem: string) => { data: TravelData; base: string } | undefined;
      /** A hazard study's sitreps file under ./areas/, such as the demo's. */
      sitrepsFile?: (stem: string) => string | undefined } = {}) {
    root.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("[data-s]") as HTMLElement | null;
      if (!b) return;
      const a = b.dataset.s ?? "";
      if (a === "close") this.close();
      else if (a === "run") void this.run(true);
      else if (a === "cluster") this.selectCluster(Number(b.dataset.v), true);
      else if (a === "fig") this.pick(b.dataset.v!);
      else if (a === "steps") { this.stepsOpen = !this.stepsOpen; this.render(); }
      else if (a === "tab") { this.tab = b.dataset.v as StudyTab; this.render(); this.pushMap(); this.hooks.showClusters?.(this.tab === "priority"); }
      else if (a.startsWith("sit")) void this.sitAction(a, b.dataset.v, b);
      else if (a === "download") {
        const fmt = (this.root.querySelector("select[data-s=fmt]") as HTMLSelectElement | null)?.value ?? "html";
        if (fmt === "trig") void this.trig().then((t) => this.download(`${this.fileStem()}.trig`, t, "application/trig"));
        else this.download(`${this.fileStem()}.html`, this.brief(), "text/html");
      }
    });
    root.addEventListener("input", (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.s === "name") this.name = t.value;
      else if (t.dataset.s === "sit-cname") this.cform.name = t.value;
      else if (t.dataset.s === "sit-ccap") this.cform.capacity = t.value;
      else if (t.dataset.s === "sit-chead") this.cform.headcount = t.value;
    });
    root.addEventListener("change", (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.s === "sit-asat") void this.showSitrep(t.value);
      else if (t.dataset.s === "sit-head" && t.dataset.v && t.value !== "") void this.sitEdit(() => this.sit!.setHeadcount(this.asAt!, t.dataset.v!, Math.max(0, Math.round(Number(t.value)))));
    });
  }

  get isOpen() { return !this.root.hidden; }

  /** Show the panel for this area; a different area clears the last one's results. run starts the steps. */
  /** key names the study in this browser's IndexedDB; with one, run uses the graph kept under it. */
  open(input: StudyInput, run = false, key?: string) {
    this.key = key ?? null;
    const geo = JSON.stringify(input.geometry);
    if (geo !== this.inputKey) {
      this.input = input;
      this.inputKey = geo;
      this.name = input.name;
      this.area = null;
      this.summary = null;
      this.priority = [];
      this.clusterNames.clear();
      this.hooks.clusters?.([]);
      this.links.clear();
      this.results = [];
      this.steps.clear();
      this.pick(null);
      this.resetSituation();
      const stem = key?.startsWith("stem:") ? key.slice(5) : null;
      this.tab = stem && this.hooks.sitrepsFile?.(stem) ? "situation" : "priority";
    }
    this.root.hidden = false;
    document.getElementById("app")?.classList.add("has-study");
    this.hooks.open?.(this.input!);
    this.render();
    this.pushMap();
    if (run) void this.run();
  }

  close() {
    this.pick(null);
    this.hooks.situation?.(null);
    this.hooks.place?.(null);
    this.root.hidden = true;
    document.getElementById("app")?.classList.remove("has-study");
    this.hooks.close?.();
  }

  /** The area last opened, open or not. */
  get current(): StudyInput | null { return this.input; }

  /** The library asgs-study, as an exported bundle with its updates, on a new Oxigraph store. */
  private load() {
    this.lib ??= (async () => {
      const [{ fromBundle }, { oxigraphExecutor }, ox] = await Promise.all([
        import("@sparql-query-lib/runtime"), import("@sparql-query-lib/runtime-oxigraph"), import("oxigraph"),
      ]);
      const res = await fetch(`${this.api}/libraries/${encodeURIComponent(STUDY_LIBRARY)}/export-bundle?updates=true${SQLIB_ENV ? `&environment=${encodeURIComponent(SQLIB_ENV)}` : ""}`);
      if (!res.ok) throw new Error(`study library: ${res.status}`);
      const { bundle } = await res.json();
      for (const q of [...Object.values(bundle.queries ?? {}), ...Object.values(bundle.updates ?? {})] as { sourceQuery: string; sourceVersion: string }[])
        void this.version(q.sourceVersion, q.sourceQuery);
      const executor = await oxigraphExecutor({});
      return { lib: fromBundle(bundle, { executor }) as unknown as Lib, store: executor.store as unknown as OxStore, namedNode: ox.namedNode };
    })();
    return this.lib;
  }

  /** Where the sqlib API serves a query version, by the version's IRI. */
  private async version(versionIri: string, query: string): Promise<Version> {
    const known = this.versions.get(versionIri);
    if (known) return known;
    const base = new URL(this.api + "/", location.href).href.replace(/\/$/, "");
    const v: Version = { iri: versionIri, query, number: null, url: `${base}/queries/${encodeURIComponent(query)}` };
    this.versions.set(versionIri, v);
    try {
      const list = await (await fetch(`${this.api}/queries/${encodeURIComponent(query)}/versions`)).json() as { id: string; version: number }[];
      const hit = list.find((x) => x.id === versionIri);
      if (hit) Object.assign(v, { number: hit.version, url: `${base}/queries/${encodeURIComponent(query)}/versions/${hit.version}` });
    } catch { /* the link stays on the query */ }
    return v;
  }

  /** A hazard area's graph as stored in the KG (study-area-of-source), or null when none is stored. */
  private async storedArea(source: string): Promise<{ nt: string } | null> {
    const args = [table(["source"], [[iri(source)]])];
    const res = await fetch(`${this.api}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/n-triples" },
      body: JSON.stringify({ targetId: KG_QUERY("study-area-of-source"), backendId: KG_BACKEND, arguments: args }),
    });
    if (!res.ok) return null;
    const nt = await res.text();
    if (!AREA.test(nt)) return null;
    const version = await this.version(res.headers.get("x-resolved-target") ?? KG_QUERY("study-area-of-source"), KG_QUERY("study-area-of-source"));
    this.links.set("weights", { query: await queryLink(KG_QUERY("study-area-of-source"), { version: version.number, backend: KG_BACKEND, arguments: args as Arg[] }) });
    return { nt };
  }

  private set(key: string, s: StepState) {
    this.steps.set(key, s);
    this.render();
  }

  /** Run the steps; without force, a graph kept in IndexedDB for this study is loaded in their place. */
  async run(force = false) {
    if (!this.input || this.busy) return;
    this.busy = true;
    this.pick(null);
    for (const s of STEPS) this.steps.set(s.key, { state: "todo" });
    this.render();
    try {
      const { lib, store, namedNode } = await this.load();
      const kept = !force && this.key ? await loadGraph(this.key) : undefined;
      // A graph kept before the rule output had a graph of its own has no inferred field: run again.
      if (kept && kept.env === SQLIB_ENV && kept.inferred !== undefined) {
        store.load(kept.nt, { format: "application/n-triples", to_graph_name: namedNode(kept.area) });
        if (kept.inferred) store.load(kept.inferred, { format: "application/n-triples", to_graph_name: namedNode(`${kept.area}/inferred`) });
        this.area = kept.area;
        this.links = new Map(kept.links);
        await this.readBack();
      }
      // A graph kept before a step was added lacks that step's record: run again.
      if (kept && kept.env === SQLIB_ENV && kept.inferred !== undefined && STEPS.every((s) => !s.tool || this.stepInfo(s.key))) {
        // Each step as recorded in the graph, with the time it took when it ran.
        for (const s of STEPS) {
          const si = this.stepInfo(s.key);
          this.steps.set(s.key, { state: "done", ms: si ? Math.max(0, Date.parse(si.ended ?? "") - Date.parse(si.started ?? "")) || undefined : undefined });
        }
        this.kept = kept.at;
        void this.initSituation();
        return;
      }
      this.kept = null;
      // Weights: a hazard area's stored graph from the KG, else the shape through the sqlib job on the
      // server; either goes into the area's graph (decision dr-hazard-area-weights-stored).
      let t0 = performance.now(), started = new Date().toISOString();
      this.set("weights", { state: "run" });
      const stored = this.input.source ? await this.storedArea(this.input.source.iri) : null;
      let nt: string, plan = "", planHash: string | undefined;
      if (stored) nt = stored.nt;
      else {
        const args = weightsArgs(this.input.geometry, this.name);
        const w = await executeKg(this.api, WEIGHTS, args, "application/n-triples");
        nt = w.text;
        if (!w.res.ok) throw Object.assign(new Error(`${WEIGHTS}: ${w.res.status} ${nt.slice(0, 160)}`), { step: "weights" });
        plan = w.target;
        const version = await this.version(plan, KG_QUERY(WEIGHTS));
        this.links.set("weights", { query: await queryLink(KG_QUERY(WEIGHTS), { version: version.number, backend: KG_BACKEND, arguments: args as Arg[] }) });
      }
      const area = AREA.exec(nt)?.[1];
      if (!area) throw Object.assign(new Error("weights: no study area in the result"), { step: "weights" });
      this.area = area;
      await lib.update("study-clear-steps").run({ arguments: [table(["area"], [[iri(area)]])] });
      await lib.update("study-clear-inferred").run({ arguments: [table(["area"], [[iri(area)]])] });
      store.load(nt, { format: "application/n-triples", to_graph_name: namedNode(area) });
      if (this.input.source) {
        store.load(this.input.source.nt, { format: "application/n-triples", to_graph_name: namedNode(area) });
        await lib.update("study-record-source").run({ arguments: [table(["area", "source"], [[iri(area), iri(this.input.source.iri)]])] });
      }
      if (!stored) await this.record(lib, area, "weights", 0, plan, planHash, started, []);
      this.set("weights", { state: "done", ms: performance.now() - t0 });

      const shares = await lib.query("study-area-shares").select({ arguments: [table(["area"], [[iri(area)]])] });
      // The rule step sees only the SA1s with people inside the area (decision dr-priority-sa1s-with-persons-inside).
      const inside = await lib.query("study-area-sa1s-inside").select({ arguments: [table(["area"], [[iri(area)]])] });
      for (const [i, s] of STEPS.entries()) {
        if (!s.tool) continue;
        t0 = performance.now();
        started = new Date().toISOString();
        this.set(s.key, { state: "run" });
        try {
          // The rule step's facts query takes the SA1s only, those with people inside.
          const args = [s.rules ? table(["sa1"], inside.results.bindings.map((b) => [b.sa1])) : shares, ...(s.args ?? [])];
          const res = await fetch(`${this.api}/execute`, {
            method: "POST",
            headers: { "content-type": "application/json", accept: s.rules ? "application/n-triples" : "application/sparql-results+json" },
            body: JSON.stringify({ targetId: KG_QUERY(s.tool), backendId: KG_BACKEND, arguments: args }),
          });
          const text = await res.text();
          if (!res.ok) throw new Error(`${s.tool}: ${res.status} ${text.slice(0, 160)}`);
          const versionIri = res.headers.get("x-resolved-target") ?? KG_QUERY(s.tool);
          const version = await this.version(versionIri, KG_QUERY(s.tool));
          this.links.set(s.key, { query: await queryLink(KG_QUERY(s.tool), { version: version.number, backend: KG_BACKEND, arguments: args as Arg[] }) });
          if (s.rules) {
            const plan = await this.runRules(s.rules, text, store, namedNode, area);
            this.links.get(s.key)!.rules = ruleSetLink(this.ruleSetIds.get(s.rules)!);
            await this.record(lib, area, s.key, i, plan, undefined, started, [], `${area}/inferred`);
            this.set(s.key, { state: "done", ms: performance.now() - t0 });
            continue;
          }
          await this.record(lib, area, s.key, i, versionIri, undefined, started, (JSON.parse(text) as Results).results.bindings);
          this.set(s.key, { state: "done", ms: performance.now() - t0 });
        } catch (e) {
          this.set(s.key, { state: "fail", error: (e as Error).message });
        }
      }
      await this.readBack();
      if (this.key && this.area) {
        await saveGraph(this.key, { area: this.area, nt: store.dump({ format: "application/n-triples", from_graph_name: namedNode(this.area) }),
          inferred: store.dump({ format: "application/n-triples", from_graph_name: namedNode(`${this.area}/inferred`) }),
          links: [...this.links], env: SQLIB_ENV, at: Date.now() });
      }
      void this.initSituation();
    } catch (e) {
      const step = (e as { step?: string }).step ?? "weights";
      this.set(step, { state: "fail", error: (e as Error).message });
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** Run a rule set of library asgs-study through sqlib on the facts (N-Triples), pinned to its current
   *  version, and load what it infers into the area's graph. Returns the rule set version's IRI. */
  private async runRules(name: string, facts: string, store: OxStore, namedNode: (v: string) => unknown, area: string): Promise<string> {
    const { graph, version } = await this.execRules(name, facts);
    // The rule set's final graph (its facts and what it inferred) goes in a graph of its own, which the
    // step records as its output.
    store.load(graph, { format: "application/n-triples", to_graph_name: namedNode(`${area}/inferred`) });
    return version;
  }

  /** Run a rule set of library asgs-study through sqlib on N-Triples, pinned to its version in
   *  SQLIB_ENV (else its current one): its final graph and the version's IRI. */
  private async execRules(name: string, facts: string): Promise<{ graph: string; version: string }> {
    const sets = await (await fetch(`${this.api}/rule-sets?library=${encodeURIComponent(STUDY_LIBRARY)}&limit=500`)).json() as { id: string; name: string }[];
    const id = sets.find((r) => r.name === name)?.id;
    if (!id) throw new Error(`rule set ${name}: not in ${STUDY_LIBRARY}`);
    this.ruleSetIds.set(name, id);
    const set = await this.ruleSetVersion(id);
    const res = await fetch(`${this.api}/rule-sets/${encodeURIComponent(id)}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: set.currentVersionNumber, dataGraphInline: facts, dataGraphInlineFormat: "application/n-triples", inferenceFormat: "application/n-triples", maxIterations: 20 }),
    });
    const out = await res.json() as { status?: string; finalGraphContent?: string; error?: string };
    if (!res.ok || out.status !== "converged") throw new Error(`rule set ${name}: ${out.error ?? out.status ?? res.status}`);
    const base = new URL(this.api + "/", location.href).href.replace(/\/$/, "");
    this.versions.set(set.currentVersion, { iri: set.currentVersion, query: `urn:rule-set:${name}`, number: set.currentVersionNumber,
      url: `${base}/rule-sets/${encodeURIComponent(id)}/versions/${set.currentVersionNumber}` });
    return { graph: out.finalGraphContent ?? "", version: set.currentVersion };
  }

  /** The rule set's version in SQLIB_ENV, else its current one. */
  private async ruleSetVersion(id: string): Promise<{ currentVersion: string; currentVersionNumber: number }> {
    const current = await (await fetch(`${this.api}/rule-sets/${encodeURIComponent(id)}`)).json() as { currentVersion: string; currentVersionNumber: number };
    if (!SQLIB_ENV) return current;
    const envs = await (await fetch(`${this.api}/environments?library=${encodeURIComponent(STUDY_LIBRARY)}`)).json() as { name: string; versions?: string[] }[];
    const pinned = new Set(envs.find((e) => e.name === SQLIB_ENV)?.versions ?? []);
    const versions = await (await fetch(`${this.api}/rule-sets/${encodeURIComponent(id)}/versions`)).json() as { id: string; version: number }[];
    const hit = versions.find((v) => pinned.has(v.id));
    if (!hit) throw new Error(`rule set ${id}: no version in environment ${SQLIB_ENV}`);
    return { currentVersion: hit.id, currentVersionNumber: hit.version };
  }

  /** Write one step and its result rows into the area's graph with the stored updates of asgs-study. */
  private async record(lib: Lib, area: string, key: string, order: number, plan: string, planHash: string | undefined, started: string, rows: Binding[], output?: string) {
    const step = `${area}/step/${key}`;
    const title = STEPS.find((s) => s.key === key)!.title;
    await lib.update("study-record-step").run({
      arguments: [table(["area", "step", "title", "order", "plan", "planHash", "started", "ended", "output"],
        [[iri(area), iri(step), lit(title), lit(order, "integer"), iri(plan), planHash ? lit(planHash) : undefined, lit(started, "dateTime"), lit(new Date().toISOString(), "dateTime"),
          output ? iri(output) : undefined]])],
    });
    if (!rows.length) return;
    const vars = ["row", "order", ...RESULT_VARS];
    await lib.update("study-record-results").run({
      arguments: [table(["area"], [[iri(area)]]), table(["step"], [[iri(step)]]),
        table(vars, rows.map((r, i) => [iri(`${step}/row/${i}`), lit(i, "integer"), ...RESULT_VARS.map((v) => r[v])]))],
    });
  }

  /** The area's summary and every step's results, read back from the graph. */
  private async readBack() {
    if (!this.area) return;
    const { lib } = await this.load();
    const arg = [table(["area"], [[iri(this.area)]])];
    const [sum, res, pri] = await Promise.all([lib.query("study-area-summary").select({ arguments: arg }), lib.query("study-results").select({ arguments: arg }),
      lib.query("study-priority").select({ arguments: arg })]);
    this.priority = pri.results.bindings.map(plain);
    this.summary = sum.results.bindings[0] ? plain(sum.results.bindings[0]) : null;
    this.results = res.results.bindings.map(plain);
    this.hooks.clusters?.(this.clusters());
    this.hooks.showClusters?.(this.tab === "priority");
  }

  private async trig(): Promise<string> {
    const { store } = await this.load();
    return store.dump({ format: "application/trig" });
  }

  private fileStem() {
    return (this.name || "study-area").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "study-area";
  }

  private download(name: string, text: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------------------------------------------------------- sitreps

  /** The hazard study's stem, from the IndexedDB key "stem:<stem>"; null for a drawn area. */
  private get stem(): string | null { return this.key?.startsWith("stem:") ? this.key.slice(5) : null; }

  private resetSituation() {
    this.sit = null;
    this.sitreps = [];
    this.asAt = null;
    this.sitView = null;
    this.derived.clear();
    this.centre = null;
    this.sitForm = null;
    this.placeAt = null;
    this.sitError = "";
    this.hooks.situation?.(null);
    this.hooks.place?.(null);
  }

  /** What derive() needs: the study library and store, KG queries through sqlib, the rule sets, and
   *  the study's travel files. */
  private async sitEnv(): Promise<Env> {
    const { lib, store, namedNode } = await this.load();
    return {
      lib, store, namedNode,
      kg: async (tool, args, step) => {
        const res = await fetch(`${this.api}/execute`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/sparql-results+json" },
          body: JSON.stringify({ targetId: KG_QUERY(tool), backendId: KG_BACKEND, arguments: args }),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`${tool}: ${res.status} ${text.slice(0, 160)}`);
        const versionIri = res.headers.get("x-resolved-target") ?? KG_QUERY(tool);
        const v = await this.version(versionIri, KG_QUERY(tool));
        if (step) this.sitLinks.set(step, await queryLink(KG_QUERY(tool), { version: v.number, backend: KG_BACKEND, arguments: args as Arg[] }));
        return { results: JSON.parse(text) as Results, version: versionIri };
      },
      rules: (name, facts) => this.execRules(name, facts),
      cutOff: async (stem, scenario) => {
        const t = this.hooks.travel?.(stem);
        if (!t) return null;
        const [exit, hosp] = await Promise.all([t.data.nearest("mb", scenario, "exit"), t.data.nearest("mb", scenario, "hospital")]);
        const fids = [...hosp].filter(([f, m]) => m == null && exit.has(f) && exit.get(f) == null).map(([f]) => f).sort((a, b) => a - b);
        const abs = (f: string) => new URL(t.base + f, location.href).href;
        return { fids, sources: [abs("exit-mb.parquet"), abs("nearest-mb.parquet")] };
      },
    };
  }

  /** After the steps: the area's sitreps, with a hazard study's sitreps file loaded first, and the
   *  latest one shown. */
  private async initSituation() {
    if (!this.area) return;
    try {
      if (this.sit?.area !== this.area) {
        this.sit = new Situation(await this.sitEnv(), this.area);
        this.derived.clear();
      }
      const file = this.stem ? this.hooks.sitrepsFile?.(this.stem) : undefined;
      if (file) {
        const r = await fetch(`./areas/${file}`, AREAS_FETCH);
        if (r.ok) await this.sit.loadTrig(await r.text());
      }
      this.sitreps = await this.sit.sitreps();
      const show = this.sitreps.some((s) => s.sitrep === this.asAt) ? this.asAt : this.sitreps.at(-1)?.sitrep ?? null;
      if (show) await this.showSitrep(show);
      else this.render();
    } catch (e) {
      this.sitError = (e as Error).message;
      this.render();
    }
  }

  /** Show a sitrep, deriving it first when this page has not, or again with force. */
  private async showSitrep(sitrep: string, force = false) {
    if (!this.sit) return;
    this.asAt = sitrep;
    this.sitBusy = true;
    this.sitError = "";
    if (this.picked && /^(sit|sitc|iso):/.test(this.picked)) this.pick(null);
    this.render();
    try {
      if (force || !this.derived.has(sitrep)) this.derived.set(sitrep, await this.sit.derive(sitrep));
      this.sitView = await this.sit.view(sitrep);
      if (this.centre && !this.sitView.centres.some((c) => c.centre === this.centre)) this.centre = null;
    } catch (e) {
      this.sitError = (e as Error).message;
    } finally {
      this.sitBusy = false;
      this.render();
      this.pushMap();
    }
  }

  /** Change the shown sitrep, then derive it again. */
  private async sitEdit(change: () => Promise<unknown>) {
    if (!this.sit || !this.asAt || this.sitBusy) return;
    try { await change(); } catch (e) { this.sitError = (e as Error).message; }
    await this.showSitrep(this.asAt, true);
  }

  /** The derivation report of a sitrep, for the measurements. */
  sitrepReport(sitrep: string) { return this.derived.get(sitrep); }

  private async sitAction(a: string, v: string | undefined, el: HTMLElement) {
    const val = (s: string) => (this.root.querySelector(`[data-s=${s}]`) as HTMLInputElement | null)?.value ?? "";
    if (a === "sit-new") { this.sitForm = this.sitForm === "sitrep" ? null : "sitrep"; this.render(); }
    else if (a === "sit-cancel") { this.sitForm = null; this.placeAt = null; this.hooks.place?.(null); this.render(); }
    else if (a === "sit-add" && this.sit) {
      const at = val("sit-at"), scenario = val("sit-scenario");
      if (!at || Number.isNaN(Date.parse(at))) return;
      this.sitForm = null;
      const sitrep = await this.sit.writeSitrep(new Date(at).toISOString(), scenario && this.stem ? scenarioIri(this.stem, scenario) : undefined);
      this.sitreps = await this.sit.sitreps();
      await this.showSitrep(sitrep, true);
    } else if (a === "sit-place") {
      this.sitForm = "centre";
      this.placeAt = null;
      this.hooks.place?.((at) => { this.placeAt = at; this.render(); });
      this.render();
    } else if (a === "sit-cadd" && this.sit && this.asAt && this.placeAt) {
      const f = this.cform, at = this.placeAt;
      if (!f.name.trim()) return;
      this.sitForm = null;
      this.placeAt = null;
      this.cform = { name: "", capacity: "", headcount: "" };
      await this.sitEdit(() => this.sit!.addCentre(this.asAt!, { name: f.name.trim(), at,
        capacity: f.capacity === "" ? undefined : Math.round(Number(f.capacity)), headcount: f.headcount === "" ? undefined : Math.round(Number(f.headcount)) }));
    } else if (a === "sit-centre" && v) this.pickCentre(v);
    else if (a === "sit-iso" && v) this.selectIsolated(v, true);
    else if (a === "sitfig" && v) this.pick(v);
    void el;
  }
  /** The tab of the panel shown. */
  private tab: StudyTab = "situation";
  /** The new centre's fields as typed, kept across renders. */
  private cform = { name: "", capacity: "", headcount: "" };

  /** Pick a centre of the shown sitrep, or drop it when picked again: its profile and catchment. */
  pickCentre(centre: string) {
    this.centre = this.centre === centre ? null : centre;
    const c = this.centre ? this.sitView?.centres.find((x) => x.centre === centre) : undefined;
    const at = c ? lonLat(c.wkt ?? "") : null;
    if (at) this.hooks.goToPoint?.(at);
    this.render();
    this.pushMap();
  }

  /** Select an item clicked on the map or in the panel: show its tab, its details and, from the
   *  panel, its place on the map. */
  selectCluster(n: number, fromPanel = false) {
    const id = `cluster:${n}`;
    if (fromPanel && this.picked === id) return this.pick(null);
    const c = this.clusters()[n - 1];
    if (c && fromPanel) this.hooks.zoom?.(c);
    this.showTab("priority");
    this.pick(id);
    this.reveal(`[data-s="cluster"][data-v="${n}"]`);
  }

  selectCentre(centre: string) {
    this.showTab("situation");
    if (this.centre !== centre) { this.centre = centre; this.render(); this.pushMap(); }
    this.reveal(`.sitn[data-v="${CSS.escape(centre)}"]`);
  }

  selectIsolated(sa1: string, fromPanel = false) {
    const id = `iso:${sa1}`;
    if (fromPanel && this.picked === id) return this.pick(null);
    if (fromPanel) this.hooks.goToSa1?.(sa1);
    this.showTab("situation");
    this.pick(id);
    this.reveal(`[data-s="sit-iso"][data-v="${CSS.escape(sa1)}"]`);
  }

  private showTab(t: StudyTab) {
    if (this.tab === t) return;
    this.tab = t;
    this.render();
    this.pushMap();
    this.hooks.showClusters?.(t === "priority");
  }

  private reveal(sel: string) {
    requestAnimationFrame(() => this.root.querySelector(sel)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  private pushMap() {
    const v = this.sitView;
    if (!v || this.root.hidden || this.tab !== "situation") return this.hooks.situation?.(null);
    this.hooks.situation?.({
      centres: v.centres.flatMap((c, i) => {
        const at = lonLat(c.wkt ?? "");
        return at ? [{ key: c.centre, n: i + 1, name: c.name, at, over: c.over === "true", on: c.centre === this.centre }] : [];
      }),
      catchment: this.centre ? v.catchments.filter((r) => r.centre === this.centre).map((r) => r.sa1) : [],
      isolated: v.isolated.map((r) => r.sa1),
    });
  }

  /** A figure's name: an age band, a total, or its classification item's name. */
  private measureLabel(f: Row): string {
    if (f.decile) return `IRSD decile ${f.decile}`;
    const m = f.measure;
    const fixed: Record<string, string> = { [SIT + "aged65"]: "Aged 65+", [SIT + "aged75"]: "Aged 75+", [SIT + "aged85"]: "Aged 85+",
      [DS + "census2021-persons"]: "Persons", [ASSIST_ALL]: "Need assistance", [DS + "census2021-language-english"]: "English not well" };
    return fixed[m] ?? this.labels.item(m) ?? tail(m);
  }

  /** The adopted figures about a centre or the isolated SA1s, by kind. */
  private sitFigures(about: string) {
    const fs = this.sitView?.figures.filter((f) => f.about === about) ?? [];
    const m = (iri: string) => fs.find((f) => f.measure === iri && !f.decile);
    return {
      persons: m(DS + "census2021-persons"),
      bands: ["65", "75", "85"].map((b) => m(SIT + `aged${b}`)),
      assist: m(ASSIST_ALL),
      english: m(DS + "census2021-language-english"),
      health: fs.filter((f) => f.measure.startsWith(CLS_HEALTH)).sort((a, b) => Number(b.value) - Number(a.value)),
      deciles: fs.filter((f) => f.decile && f.measure === IRSD).sort((a, b) => Number(a.decile) - Number(b.decile)),
    };
  }

  private sitStat(f: Row | undefined) {
    if (!f) return "";
    const id = `sit:${f.figure}`;
    return `<button class="stat${this.picked === id ? " on" : ""}" data-s="sitfig" data-v="${esc(id)}" title="Where it comes from"><b class="num">${fmt(Number(f.value))}</b><span>${esc(this.measureLabel(f))}</span>${f.registered === "true" ? `<small>registered</small>` : ""}</button>`;
  }

  private sitProfile(about: string, top: number): string {
    const f = this.sitFigures(about);
    let h = `<div class="stats">${[f.persons, ...f.bands, f.assist, f.english].map((x) => this.sitStat(x)).join("")}</div>`;
    if (f.health.length) h += f.health.slice(0, top).map((x) => { const id = `sit:${x.figure}`; return `<button class="srow${this.picked === id ? " on" : ""}" data-s="sitfig" data-v="${esc(id)}" title="Where it comes from"><span>${esc(this.measureLabel(x))}${x.registered === "true" ? " <small>registered</small>" : ""}</span><span class="num">${fmt(Number(x.value))}</span></button>`; }).join("");
    if (f.deciles.length) {
      const by = new Map(f.deciles.map((d) => [Number(d.decile), d]));
      const max = Math.max(...f.deciles.map((d) => Number(d.value)), 1);
      h += `<div class="sdec" role="group" aria-label="Persons by IRSD decile">${Array.from({ length: 10 }, (_, i) => {
        const d = by.get(i + 1), n = d ? Number(d.value) : 0, id = d ? `sit:${d.figure}` : "";
        return `<button class="${this.picked === id && id ? "on" : ""}" ${d ? `data-s="sitfig" data-v="${esc(id)}"` : "disabled"} title="IRSD decile ${i + 1}: ${fmt(n)} persons"><small class="num">${short(n)}</small><i style="height:${n ? Math.max(2, (n / max) * 36) : 0}px"></i><span>${i + 1}</span></button>`;
      }).join("")}</div>`;
    }
    return h;
  }

  private sitHtml(): string {
    if (!this.area || !this.results.length) return "";
    const v = this.sitView, cur = this.sitreps.find((s) => s.sitrep === this.asAt);
    const scenarios = this.stem ? this.hooks.travel?.(this.stem)?.data.scenarios ?? [] : [];
    let h = `<div class="sec sit"><h2>Situation at<span class="snote">${this.sitBusy ? "deriving…" : ""}</span></h2><div class="sitbar">`;
    if (this.sitreps.length) h += `<select data-s="sit-asat" aria-label="Situation at" title="Situation at">${this.sitreps.map((s) => `<option value="${esc(s.sitrep)}"${s.sitrep === this.asAt ? " selected" : ""}>${esc(when(s.at))}</option>`).join("")}</select>`;
    h += `<button class="btn" data-s="sit-new" aria-pressed="${this.sitForm === "sitrep"}">New situation</button></div>`;
    if (this.sitForm === "sitrep") {
      const next = cur ? new Date(Date.parse(cur.at) + 12 * 3600e3) : new Date();
      h += `<div class="sitform"><input type="datetime-local" data-s="sit-at" aria-label="Time" value="${localInput(next)}">${scenarios.length
        ? `<select data-s="sit-scenario" aria-label="Road closures" title="Road closures">${scenarios.map((x) => `<option value="${esc(x.id)}"${cur?.scenario && scenarioOf(cur.scenario)?.id === x.id ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : ""}
        <button class="btn primary" data-s="sit-add">Add</button><button class="btn" data-s="sit-cancel">Cancel</button></div>`;
    }
    const sc = cur?.scenario ? scenarioOf(cur.scenario) : null;
    const scLabel = sc ? scenarios.find((x) => x.id === sc.id)?.label ?? sc.id : "";
    if (cur) {
      h += `<div class="sitmeta">${cur.note ? `<span class="pill sitnote" title="${esc(cur.note)}">${/illustrative/i.test(cur.note) ? "Illustrative" : "Note"}</span>` : ""}${scLabel ? `<span class="snote" title="Road closures">${esc(scLabel)}</span>` : ""}</div>`;
    }
    if (this.sitError) h += `<div class="serr" title="${esc(this.sitError)}">${esc(this.sitError.slice(0, 160))}</div>`;
    if (v && cur) {
      h += `<h3>Centres</h3>${v.centres.map((c, i) => {
        const over = c.over === "true";
        return `<div class="sitc${c.centre === this.centre ? " on" : ""}"><button class="sitn" data-s="sit-centre" data-v="${esc(c.centre)}" title="Profile and catchment"><b class="num">${i + 1}</b><span>${esc(c.name)}</span></button>${over
          ? `<button class="sflag" data-s="sitfig" data-v="${esc(`sitc:${c.centre}`)}" title="Where it comes from">Over capacity</button>` : ""}<input type="number" min="0" class="num" data-s="sit-head" data-v="${esc(c.centre)}" value="${esc(c.headcount ?? "")}" aria-label="Headcount" title="Headcount"><span class="cap num" title="Capacity">/ ${esc(c.capacity ?? "–")}</span></div>`;
      }).join("")}`;
      h += `<div class="sitbar"><button class="btn" data-s="sit-place" aria-pressed="${this.sitForm === "centre"}">Place centre</button></div>`;
      if (this.sitForm === "centre") {
        const f = this.cform;
        h += `<div class="sitform"><input data-s="sit-cname" placeholder="Name" aria-label="Name" value="${esc(f.name)}"><input type="number" min="0" data-s="sit-ccap" placeholder="Capacity" aria-label="Capacity" value="${esc(f.capacity)}"><input type="number" min="0" data-s="sit-chead" placeholder="Headcount" aria-label="Headcount" value="${esc(f.headcount)}">
          <span class="num snote" title="Point on the map">${this.placeAt ? `${this.placeAt[1].toFixed(3)}, ${this.placeAt[0].toFixed(3)}` : "no point"}</span><button class="btn primary" data-s="sit-cadd" ${this.placeAt ? "" : "disabled"}>Add</button><button class="btn" data-s="sit-cancel">Cancel</button></div>`;
      }
      const c = v.centres.find((x) => x.centre === this.centre);
      if (c) {
        h += `<h3>${esc(c.name)}<span class="pill" title="Census 2021 counts of the centre's catchment, scaled to its headcount">Estimate</span><span class="snote">${fmt(Number(c.sa1s ?? 0))} SA1s</span></h3>`;
        h += c.scale ? this.sitProfile(c.centre, 5) : `<div class="snote">No headcount</div>`;
      }
      if (v.isolated.length) {
        const need = v.isolated.filter((r) => r.resupply === "true");
        h += `<h3>Isolated SA1s<span class="snote">${v.isolated.length}${need.length ? ` · ${need.length} need resupply` : ""}</span></h3>${v.isolated.map((r) => {
          const id = `iso:${r.sa1}`;
          const on = this.picked === id;
          return `<button class="srow${on ? " on" : ""}" data-s="sit-iso" data-v="${esc(r.sa1)}" aria-expanded="${on}" title="${esc(`${r.meshBlocks} Mesh Blocks cut off`)}"><span>SA1 ${esc(tail(r.sa1))}${r.resupply === "true" ? ` <small class="flag">Resupply</small>` : ""}</span><span class="num">${fmt(Number(r.persons ?? 0))}</span></button>${on
            ? `<dl class="sdet"><div><dt>Mesh Blocks cut off</dt><dd class="num">${esc(r.meshBlocks ?? "")}</dd></div><div><dt>Persons in them</dt><dd class="num">${fmt(Number(r.persons ?? 0))}</dd></div><div><dt>Share of the SA1</dt><dd class="num">${Math.round(Number(r.share ?? 0) * 100)}%</dd></div><div><dt>Road closures</dt><dd>${esc(scLabel || "–")}</dd></div></dl>` : ""}`;
        }).join("")}`;
        if (need.length) h += `<h3 title="Census 2021 counts of the persons in the cut-off Mesh Blocks">Resupply needs<span class="pill">Estimate</span></h3>${this.sitProfile(`${cur.sitrep}/isolated`, 3)}`;
      }
    }
    return h + `</div>`;
  }

  /** Where a sitrep figure, flag or isolated SA1 comes from, for the provenance panel. */
  private sitTrace(id: string): Trace | null {
    const v = this.sitView, cur = this.sitreps.find((s) => s.sitrep === this.asAt);
    if (!v || !cur) return null;
    const i = id.indexOf(":"), kind = id.slice(0, i), arg = id.slice(i + 1);
    const ran = (s: Row | undefined): [string, string][] => s?.started ? [["Ran", `${s.started.replace("T", " ").slice(0, 19)} UTC, ${Math.max(0, Date.parse(s.ended ?? "") - Date.parse(s.started))} ms`]] : [];
    const sitBox: TraceStep = { title: `Situation at ${when(cur.at)}`, sub: cur.note && /illustrative/i.test(cur.note) ? "illustrative" : "observed", kind: "observed", iri: cur.sitrep,
      record: [["Situation", cur.sitrep], ["At", cur.at], ...(cur.scenario ? [["Scenario", cur.scenario] as [string, string]] : []), ...(cur.note ? [["Note", cur.note] as [string, string]] : [])] };
    const stepBox = (iri: string | undefined, k: "calculated" | "inferred"): TraceStep => {
      const s = v.steps.find((x) => x.step === iri);
      return { title: s?.title ?? tail(iri ?? ""), sub: k === "inferred" ? "rule set" : "query", kind: k, iri, href: (iri && this.sitLinks.get(iri)) || this.versions.get(s?.plan ?? "")?.url,
        record: [["Activity", iri ?? ""], ["Plan", s?.plan ?? ""], ...ran(s)] };
    };
    const rules = stepBox(`${cur.sitrep}/step/rules`, "inferred");
    const w = this.stepInfo("weights");
    const weights: TraceStep = { title: "Mesh Block weights", sub: w?.planHash ? "area-weights job" : w?.plan?.startsWith(KG_QUERY(WEIGHTS)) ? "area-weights query" : "stored with the area", href: w?.href, kind: "calculated", iri: w?.step,
      record: [["Activity", w?.step ?? ""], ["Plan", w?.plan ?? ""]] };
    if (kind === "sit") {
      const f = v.figures.find((x) => x.figure === arg);
      if (!f) return null;
      const reg = f.registered === "true", iso = f.about.endsWith("/isolated");
      const tool = /(area-[a-z-]+)$/.exec(f.step ?? "")?.[1] ?? "";
      const who = iso ? "Isolated SA1s" : v.centres.find((c) => c.centre === f.about)?.name ?? tail(f.about);
      const label = `${who}: ${this.measureLabel(f)}`, value = fmt(Number(f.value));
      const derivation = reg ? [sitBox, rules] : iso
        ? [sitBox, { ...this.noRouteBox(v, cur), title: "No route" }, stepBox(f.step, "calculated"), rules]
        : [weights, sitBox, stepBox(`${cur.sitrep}/step/catchments`, "calculated"), stepBox(f.step, "calculated"), rules];
      return { label, value, entities: reg ? [] : TOOL_KG[tool] ?? [], ingest: [], derivation,
        result: { title: label, sub: `${value} ${reg ? "registered" : "estimate"}`, kind: "inferred", iri: f.figure,
          record: [["Figure", f.figure], ["About", f.about], ["Measure", f.measure], ["Value", f.value], ["Situation", cur.sitrep]] } };
    }
    if (kind === "sitc") {
      const c = v.centres.find((x) => x.centre === arg);
      if (!c) return null;
      return { label: `${c.name}: over capacity`, value: `${c.headcount} / ${c.capacity}`, entities: [], ingest: [], derivation: [sitBox, rules],
        result: { title: `${c.name}: over capacity`, sub: `${c.headcount} / ${c.capacity}`, kind: "inferred", iri: c.centre,
          record: [["Centre", c.centre], ["Headcount", c.headcount ?? ""], ["Capacity", c.capacity ?? ""], ["Update", cur.sitrep]] } };
    }
    if (kind === "iso") {
      const r = v.isolated.find((x) => x.sa1 === arg);
      if (!r) return null;
      const t = this.stem ? this.hooks.travel?.(this.stem) : undefined;
      const file = (f: string): TraceStep => ({ title: f, sub: "travel precompute", href: t ? new URL(t.base + f, location.href).href : undefined, kind: "calculated",
        record: [["File", t ? new URL(t.base + f, location.href).href : f], ["README", `${REPO}/blob/main/pattern/travel/README.md`]] });
      const label = `SA1 ${tail(r.sa1)}`, value = r.resupply === "true" ? `${fmt(Number(r.persons ?? 0))} persons cut off` : "isolated";
      return { label, value, entities: [DS + "census2021-mesh-blocks"], ingest: [file("exit-mb.parquet"), file("nearest-mb.parquet")],
        derivation: [sitBox, this.noRouteBox(v, cur, r), rules],
        result: { title: label, sub: r.resupply === "true" ? "isolated, needs resupply" : "isolated", kind: "inferred", iri: r.sa1,
          record: [["SA1", r.sa1], ["Mesh Blocks cut off", r.meshBlocks ?? ""], ["Persons", r.persons ?? ""], ["Share", r.share ?? ""], ["Update", cur.sitrep]] } };
    }
    return null;
  }

  private noRouteBox(v: NonNullable<StudyPanel["sitView"]>, cur: Row, r?: Row): TraceStep {
    const fact = r?.fact ?? v.isolated[0]?.fact;
    return { title: "No route facts", sub: "mesh-block-persons", kind: "calculated", iri: fact, href: this.sitLinks.get(`${cur.sitrep}/noroute`),
      record: [["Fact", fact ?? ""], ["Query", KG_QUERY("mesh-block-persons")], ...(this.sitLinks.get(`${cur.sitrep}/noroute`) ? [["sqlib", this.sitLinks.get(`${cur.sitrep}/noroute`)!] as [string, string]] : [])] };
  }

  // ---------------------------------------------------------------- the figures

  /** The figures of the brief, each with the step that made it: from the rows read back from the graph. */
  private figures() {
    const by = (key: string) => this.results.filter((r) => r.step === `${this.area}/step/${key}` && r.estimate != null);
    const one = (r: Row | undefined) => (r ? { est: Number(r.estimate), low: Number(r.low ?? r.estimate), high: Number(r.high ?? r.estimate), row: r.row } : null);
    const persons = one(by("persons").find((r) => r.dataset === DS + "census2021-persons"));
    const bands = by("age").map((r) => ({ band: r.band, ...one(r)! }));
    const assist = one(by("assistance").find((r) => tail(r.item ?? "") === "all"));
    const assistDen = one(by("assistance").find((r) => r.total === "true"));
    const eng = by("english");
    const engTotal = one(eng.find((r) => r.total === "true"));
    const langs = eng.filter((r) => r.total !== "true" && r.item).sort((a, b) => Number(b.estimate) - Number(a.estimate)).slice(0, 5)
      .map((r) => ({ label: this.labels.item(r.item) ?? tail(r.item), ...one(r)! }));
    const deciles = by("seifa").map((r) => ({ decile: Number(r.decile), ...one(r)! })).sort((a, b) => a.decile - b.decile);
    const health = by("health").filter((r) => r.total !== "true" && r.item).sort((a, b) => Number(b.estimate) - Number(a.estimate))
      .map((r) => ({ label: this.labels.item(r.item) ?? tail(r.item), ...one(r)! }));
    return { persons, bands, assist, assistDen, engTotal, langs, deciles, health };
  }

  /** Names for the clusters, such as the SA2 of their first SA1, shown beside the number. */
  setClusterNames(names: Map<string, string>) {
    this.clusterNames = names;
    this.render();
  }

  /** The priority SA1s by cluster, the cluster with most persons inside the area first, numbered from 1. */
  clusters(): Cluster[] {
    const by = new Map<string, Cluster>();
    for (const r of this.priority) {
      const c = by.get(r.cluster) ?? { n: 0, id: r.cluster, sa1s: [], persons: 0, measures: [] };
      c.sa1s.push(r.sa1);
      c.persons += Number(r.persons ?? 0);
      for (const m of (r.measures ?? "").split(" ")) if (MEASURES[m] && !c.measures.includes(MEASURES[m])) c.measures.push(MEASURES[m]);
      by.set(r.cluster, c);
    }
    return [...by.values()].sort((a, b) => b.persons - a.persons || a.id.localeCompare(b.id)).map((c, i) => ({ ...c, n: i + 1 }));
  }

  /** A picked cluster's SA1s, each with its persons inside the area and what made it a priority SA1. */
  private clusterDetail(c: Cluster): string {
    const rows = this.priority.filter((r) => c.sa1s.includes(r.sa1)).sort((a, b) => Number(b.persons ?? 0) - Number(a.persons ?? 0));
    return `<div class="sdet"><table><thead><tr><th>SA1</th><th>Priority for</th><th class="num">Persons</th></tr></thead><tbody>${rows.map((r) =>
      `<tr><td class="num">${esc(tail(r.sa1))}</td><td>${esc((r.measures ?? "").split(" ").map((m) => MEASURES[m]).filter(Boolean).join(", "))}</td><td class="num">${fmt(Number(r.persons ?? 0))}</td></tr>`).join("")}</tbody></table></div>`;
  }

  /** The step record of a figure: its activity, query version and times. */
  private stepInfo(key: string) {
    const r = this.results.find((x) => x.step === `${this.area}/step/${key}`);
    if (!r) return null;
    const v = r.plan ? this.versions.get(r.plan) : undefined;
    return { step: r.step, title: r.title, plan: r.plan, planHash: r.planHash, started: r.started, ended: r.ended,
      href: this.links.get(key)?.rules ?? this.links.get(key)?.query ?? v?.url ?? r.plan, label: v ? `${tail(v.query)} v${v.number ?? "?"}` : r.planHash ? `${JOB}` : tail(r.plan ?? "") };
  }

  /** Whether the area has results read back from its graph. */
  get hasResults() { return this.results.length > 0; }
  /** The study area's IRI, once the weights have run. */
  get areaIri() { return this.area; }

  /** The stored query area-focus on this area's SA1 shares: per SA1 the persons aged 75 and over
   *  ("aged75"), needing assistance or speaking English not well, those inside, and the Ed4 SA1's
   *  fid, km² and bbox, for the focus map. */
  async focus(kind: string): Promise<Row[]> {
    if (!this.area) return [];
    const { lib } = await this.load();
    const shares = await lib.query("study-area-shares").select({ arguments: [table(["area"], [[iri(this.area)]])] });
    const res = await fetch(`${this.api}/execute`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/sparql-results+json" },
      body: JSON.stringify({ targetId: KG_QUERY("area-focus"), backendId: KG_BACKEND, arguments: [shares, table(["focus"], [[lit(kind)]])] }),
    });
    if (!res.ok) throw new Error(`area-focus: ${res.status} ${(await res.text()).slice(0, 160)}`);
    return ((await res.json()) as Results).results.bindings.map(plain);
  }

  /** Every triple about a resource in the study store (study-resource), as (p, o) terms. */
  async describe(resource: string): Promise<{ p: Term; o: Term }[]> {
    if (!this.lib) return [];
    const { lib } = await this.load();
    const r = await lib.query("study-resource").select({ arguments: [table(["resource"], [[iri(resource)]])] });
    return r.results.bindings.filter((b) => b.p && b.o).map((b) => ({ p: b.p, o: b.o }));
  }

  /** Drop the picked figure, as when the provenance panel closes. */
  clearPick() { if (this.picked) this.pick(this.picked); }

  /** Pick a figure for the provenance panel, or null for none; picking the picked one again drops it. */
  private pick(id: string | null) {
    this.picked = id && id !== this.picked ? id : null;
    const t = this.picked ? this.trace(this.picked) : null;
    if (!t) this.picked = null;
    this.hooks.trace?.(t);
    this.render();
  }

  /** Where a figure comes from: the KG entities its query read, the steps that made it, and its result. */
  private trace(id: string): Trace | null {
    if (/^(sit|sitc|iso):/.test(id)) return this.sitTrace(id);
    const [kind, arg] = id.split(":");
    const f = this.figures();
    let label = "", value = "", key = kind, extra: [string, string][] = [], row: string | undefined;
    const num = (x: { est: number; row?: string } | null | undefined) => { row = x?.row; return x ? fmt(x.est) : ""; };
    if (kind === "persons") [label, value] = ["Persons", num(f.persons)];
    else if (kind === "age") [label, value] = [`Aged ${arg}`, num(f.bands.find((b) => b.band === arg))];
    else if (kind === "assistance") [label, value] = ["Need assistance", num(f.assist)];
    else if (kind === "english") [label, value] = ["English not well", num(f.engTotal)];
    else if (kind === "lang") { key = "english"; const l = f.langs[Number(arg)]; if (!l) return null; [label, value] = [l.label, num(l)]; }
    else if (kind === "health") { const c = f.health[Number(arg)]; if (!c) return null; [label, value] = [c.label, num(c)]; }
    else if (kind === "seifa") [label, value] = [`IRSD decile ${arg}`, num(f.deciles.find((d) => d.decile === Number(arg)))];
    else if (kind === "cluster") {
      key = "priority";
      const c = this.clusters()[Number(arg) - 1];
      if (!c) return null;
      [label, value] = [`Cluster ${c.n}${this.clusterNames.get(c.id) ? `, ${this.clusterNames.get(c.id)}` : ""}`, `${fmt(c.persons)} persons`];
      row = c.id;
      extra = [["Cluster", c.id], ["SA1s", c.sa1s.map(tail).join(" ")], ["Measures", c.measures.join(", ")]];
    } else return null;
    if (!value) return null;
    const ran = (x: { started?: string; ended?: string } | null): [string, string][] => x?.started
      ? [["Ran", `${x.started.replace("T", " ").slice(0, 19)} UTC, ${Math.max(0, Date.parse(x.ended ?? "") - Date.parse(x.started))} ms`]] : [];
    const w = this.stepInfo("weights"), si = this.stepInfo(key), l = this.links.get(key);
    const derivation: TraceStep[] = [{
      title: "Mesh Block weights", sub: w?.planHash ? "area-weights job" : w?.plan?.startsWith(KG_QUERY(WEIGHTS)) ? "area-weights query" : "stored with the area", href: w?.href, kind: "calculated", iri: w?.step,
      record: [["Activity", w?.step ?? ""], ["Plan", w?.plan ?? ""], ...(w?.planHash ? [["Job hash", w.planHash] as [string, string]] : []), ...ran(w)],
    }];
    const step = STEPS.find((x) => x.key === key)!;
    if (step.rules) {
      derivation.push({ title: step.tool!, sub: "facts", href: l?.query, kind: "calculated", record: [["Query", KG_QUERY(step.tool!)], ...(l?.query ? [["sqlib", l.query] as [string, string]] : [])] });
      derivation.push({ title: `${step.rules} rules`, sub: "rule set", href: l?.rules, kind: "inferred", iri: si?.step,
        record: [["Activity", si?.step ?? ""], ["Rule set version", si?.plan ?? ""], ...(l?.rules ? [["sqlib", l.rules] as [string, string]] : []), ...ran(si)] });
    } else {
      derivation.push({ title: si?.label ?? step.tool!, sub: "query", href: si?.href, kind: "calculated", iri: si?.step,
        record: [["Activity", si?.step ?? ""], ["Query version", si?.plan ?? ""], ...(si?.href ? [["sqlib", si.href] as [string, string]] : []), ...ran(si)] });
    }
    const s = this.summary;
    return {
      label, value, entities: STEP_KG[key] ?? [],
      ingest: key === "priority" ? [{ title: "sa1-priority", sub: "etl job", href: `${REPO}/blob/main/pattern/study/jobs/sa1-priority.json`, kind: "calculated",
        record: [["Job", `${REPO}/blob/main/pattern/study/jobs/sa1-priority.json`], ["Graph", STEP_KG.priority[0]]] }] : [],
      source: s?.source ? { iri: s.source, title: s.sourceOriginTitle ?? s.sourceTitle ?? tail(s.source), href: s.sourceOrigin ?? s.source, license: s.sourceLicense, via: s.source } : undefined,
      derivation,
      result: { title: label, sub: value, kind: step.rules ? "inferred" : "calculated", iri: row ?? si?.step,
        record: [["Area", this.area ?? ""], ["Activity", si?.step ?? ""], ...extra, ...ran(si)] },
    };
  }

  private range(x: { est: number; low: number; high: number }) {
    return Math.round(x.low) === Math.round(x.high) ? "" : `${fmt(x.low)}–${fmt(x.high)}`;
  }

  // ---------------------------------------------------------------- the panel

  render() {
    if (this.root.hidden) return;
    const icon = { todo: "○", run: "✱", done: "✓", fail: "✗" } as const;
    let h = `<div class="dhead"><div class="line"><span class="pill" style="color:var(--b2)">Study area</span><button class="pcol" data-s="close" aria-label="Hide the study panel" title="Hide the panel">»</button></div>
      <input class="sname" data-s="name" value="${esc(this.name)}" aria-label="Name">
      ${this.input?.source ? `<div class="ssrc" title="${esc(this.input.source.iri)}">${esc(this.input.source.label)}</div>` : ""}
      <div class="acts">${this.runButton()}<span class="dlgrp"><button class="btn" data-s="download" ${this.results.length ? "" : "disabled"}>Download</button><select data-s="fmt" aria-label="Format" ${this.results.length ? "" : "disabled"}><option value="html" title="One-page brief">HTML</option><option value="trig" title="The study graph with its PROV records">TriG</option></select></span></div></div>`;
    const states = STEPS.map((s) => this.steps.get(s.key)?.state ?? "todo");
    const ms = STEPS.reduce((n, s) => n + (this.steps.get(s.key)?.ms ?? 0), 0);
    const showSteps = this.stepsOpen || this.busy || !this.results.length || states.includes("fail");
    const stepsHead = `<h2><button class="stoggle" data-s="steps" aria-expanded="${showSteps}">${showSteps ? "▾" : "▸"} Steps</button>
      <span class="snote">${states.filter((x) => x === "done").length} of ${STEPS.length}${ms ? ` · ${(ms / 1000).toFixed(1)} s` : ""}${this.kept ? ` · <span title="Kept in this browser. Run again for a new run.">saved ${esc(new Date(this.kept).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span>` : ""}</span></h2>`;
    const stepsList = `<ol class="ssteps">${STEPS.map((s) => {
      const st = this.steps.get(s.key);
      const l = this.links.get(s.key);
      const title = l?.rules ? `<a href="${esc(l.rules)}" target="_blank" rel="noopener" title="Rule set in sqlib">${esc(s.title)}</a>${l.query ? ` <a class="sq" href="${esc(l.query)}" target="_blank" rel="noopener" title="Facts query in sqlib">facts</a>` : ""}`
        : l?.query ? `<a href="${esc(l.query)}" target="_blank" rel="noopener" title="Query in sqlib">${esc(s.title)}</a>`
        : s.key === "weights" && st?.state === "done" ? `<a href="${esc(`${REPO}/blob/main/${JOB}`)}" target="_blank" rel="noopener" title="sqlib etl job">${esc(s.title)}</a>` : esc(s.title);
      return `<li class="${st?.state ?? "todo"}"><i>${icon[st?.state ?? "todo"]}</i><span>${title}</span>${st?.ms != null ? `<span class="num">${Math.round(st.ms)} ms</span>` : ""}${st?.error ? `<div class="serr" title="${esc(st.error)}">${esc(st.error.slice(0, 120))}</div>` : ""}</li>`;
    }).join("")}</ol>`;
    h += `<div id="placeslot"></div>`;
    const tabs = this.results.length ? STUDY_TABS : [];
    if (tabs.length) h += `<div class="stabs" role="tablist">${tabs.map((t) => `<button role="tab" data-s="tab" data-v="${t.k}" aria-selected="${this.tab === t.k}" title="${esc(t.tip)}">${t.label}</button>`).join("")}</div>`;
    if (this.priority.length && this.tab === "priority") {
      const cs = this.clusters();
      h += `<div class="sec"><h2>Priority SA1s<span class="snote">${cs.reduce((n, c) => n + c.sa1s.length, 0)} SA1s, ${cs.length} clusters</span></h2><div class="sclus">${cs.map((c) => {
        const on = this.picked === `cluster:${c.n}`;
        return `<button class="scl${on ? " on" : ""}" data-s="cluster" data-v="${c.n}" aria-expanded="${on}"><b class="num">${c.n}</b><span>${esc(this.clusterNames.get(c.id) || tail(c.id))}<small>${c.sa1s.length} SA1s · ${esc(c.measures.join(", "))}</small></span><span class="num">${fmt(c.persons)}<small>persons</small></span></button>${on ? this.clusterDetail(c) : ""}`;
      }).join("")}</div></div>`;
    }
    if (this.results.length && this.tab === "demo") {
      const f = this.figures();
      const stat = (label: string, x: { est: number; low: number; high: number } | null, key: string) => {
        if (!x) return "";
        const si = this.stepInfo(key);
        const r = this.range(x);
        return `<button class="stat${this.picked === key ? " on" : ""}" data-s="fig" data-v="${esc(key)}" title="Where it comes from${si ? `: ${esc(si.label)}` : ""}"><b class="num">${fmt(x.est)}</b><span>${esc(label)}</span>${r ? `<small class="num" title="Mesh Blocks wholly inside to every Mesh Block the area touches">${r}</small>` : ""}</button>`;
      };
      h += `<div class="sec"><h2>Who lives here</h2><div class="stats">${stat("Persons", f.persons, "persons")}${f.bands.map((b) => stat(`Aged ${b.band}`, b, `age:${b.band}`)).join("")}${stat("Need assistance", f.assist, "assistance")}${stat("English not well", f.engTotal, "english")}</div></div>`;
      if (f.langs.length) h += `<div class="sec"><h2>Languages, English not well</h2>${f.langs.map((l, i) => `<button class="srow${this.picked === `lang:${i}` ? " on" : ""}" data-s="fig" data-v="lang:${i}" title="Where it comes from"><span>${esc(l.label)}</span><span class="num">${fmt(l.est)}</span></button>`).join("")}</div>`;
      if (f.health.length) h += `<div class="sec"><h2>Long-term health conditions</h2>${f.health.map((c, i) => `<button class="srow${this.picked === `health:${i}` ? " on" : ""}" data-s="fig" data-v="health:${i}" title="Where it comes from"><span>${esc(c.label)}</span><span class="num">${fmt(c.est)}</span></button>`).join("")}</div>`;
      if (f.deciles.length) {
        const byDecile = new Map(f.deciles.map((d) => [d.decile, d.est]));
        const ten = Array.from({ length: 10 }, (_, i) => ({ decile: i + 1, est: byDecile.get(i + 1) ?? 0 }));
        const max = Math.max(...ten.map((d) => d.est), 1);
        h += `<div class="sec"><h2>Persons by SA2 IRSD decile</h2><div class="sdec" role="group" aria-label="Persons by decile">${ten.map((d) =>
          `<button class="${this.picked === `seifa:${d.decile}` ? "on" : ""}" data-s="fig" data-v="seifa:${d.decile}" title="Decile ${d.decile}: ${fmt(d.est)} persons"><small class="num">${short(d.est)}</small><i style="height:${d.est ? Math.max(2, (d.est / max) * 48) : 0}px"></i><span>${d.decile}</span></button>`).join("")}</div>
          <div class="saxis"><span>1 most disadvantaged</span><span>10 least</span></div></div>`;
      }
    }
    if (this.tab === "situation") h += this.sitHtml();
    h += `<div class="sec">${stepsHead}${showSteps ? stepsList : ""}</div>`;
    this.root.innerHTML = h;
    const slot = this.root.querySelector<HTMLElement>("#placeslot");
    if (slot) this.hooks.rendered?.(slot);
  }

  /** Run before the first run; after it, only when a step failed or the results came from this
   *  browser's store, since the same area over the same KG gives the same results. */
  private runButton(): string {
    const failed = [...this.steps.values()].some((x) => x.state === "fail");
    if (this.steps.size && !failed && !this.kept) return "";
    const label = !this.steps.size ? "Run" : "Run again";
    return `<button class="btn primary" data-s="run" ${this.busy ? "disabled" : ""}${this.kept ? ' title="Results kept in this browser"' : ""}>${label}</button>`;
  }

  // ---------------------------------------------------------------- the brief

  /** A one-page HTML brief: every figure links to the query version that made it and to its PROV record. */
  brief(): string {
    const f = this.figures();
    const s = this.summary;
    const keys = STEPS.map((x) => x.key);
    const info = new Map(keys.map((k) => [k, this.stepInfo(k)]));
    const anchor = (k: string) => `step-${k}`;
    const cell = (k: string) => {
      const si = info.get(k);
      return si ? `<a href="${esc(si.href)}">${esc(si.label)}</a> · <a href="#${anchor(k)}">PROV</a>` : "";
    };
    const row = (label: string, x: { est: number; low: number; high: number } | null, k: string) =>
      x ? `<tr><td>${esc(label)}</td><td class="n">${fmt(x.est)}</td><td class="n r">${this.range(x)}</td><td class="src">${cell(k)}</td></tr>` : "";
    const rings = this.input ? outerRings(this.input.geometry) : [];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const r of rings) for (const [x, y] of r) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    const k = 120 / Math.max(x1 - x0, y1 - y0, 1e-9);
    const step = (r: [number, number][]) => Math.max(1, Math.floor(r.length / 400));
    const pts = rings.map((r) => r.filter((_, i) => i % step(r) === 0).map(([x, y]) => `${((x - x0) * k).toFixed(1)},${((y1 - y) * k).toFixed(1)}`).join(" "));
    const when = new Date().toISOString().slice(0, 10);
    const pct = (a: number, b: number | undefined) => (b ? ` (${((a / b) * 100).toFixed(1)}%)` : "");
    const pTotal = f.persons?.est;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(this.name)}: study area brief</title>
<style>
@page{size:A4;margin:14mm}
body{font:12.5px/1.45 system-ui,sans-serif;color:#1d232a;max-width:180mm;margin:0 auto;padding:12px}
h1{font-size:20px;margin:0 0 2px}h2{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#5b6670;margin:16px 0 4px}
.meta{color:#5b6670}.top{display:flex;gap:16px;align-items:flex-start}.top svg{flex:none;border:1px solid #d4d9de;background:#f6f8f9}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e3e7ea;padding:3px 6px;text-align:left;vertical-align:top}
th{font-weight:600;color:#5b6670;font-size:11px}.n{text-align:right;font-variant-numeric:tabular-nums}.r{color:#5b6670}
.src{font-size:11px}a{color:#2f5d8a}.prov td{font-size:11px;word-break:break-all}.foot{margin-top:12px;font-size:11px;color:#5b6670}
</style></head><body>
<div class="top"><svg width="132" height="132" viewBox="-6 -6 132 132">${pts.map((p) => `<polygon points="${p}" fill="rgba(47,93,138,.18)" stroke="#2f5d8a" stroke-width="1.5"/>`).join("")}</svg>
<div><h1>${esc(this.name)}</h1><div class="meta">Study area brief, ${when}</div>
<div class="meta">${s ? `${fmt(Number(s.sa1s))} SA1s (ASGS Edition 3) · ${fmt(Number(s.persons))} Mesh Block persons` : ""}</div>
${s?.source ? `<div class="meta">From <a href="${esc(s.source)}">${esc(s.sourceTitle ?? tail(s.source))}</a>${s.sourceOrigin ? `, derived from <a href="${esc(s.sourceOrigin)}">${esc(s.sourceOriginTitle ?? s.sourceOrigin)}</a>` : ""}${s.sourceLicense ? ` (<a href="${esc(s.sourceLicense)}">licence</a>)` : ""}</div>` : ""}
<div class="meta"><a href="#${anchor("weights")}">Weights PROV</a> · <span style="word-break:break-all">${esc(this.area ?? "")}</span></div></div></div>
<h2>Who lives here</h2>
<table><tr><th>Figure</th><th class="n">Estimate</th><th class="n">Range</th><th>Query · record</th></tr>
${row("Persons", f.persons, "persons")}
${f.bands.map((b) => row(`Aged ${b.band}${pct(b.est, pTotal)}`, b, "age")).join("")}
${f.assist ? row(`Need assistance with core activities${pct(f.assist.est, f.assistDen?.est)}`, f.assist, "assistance") : ""}
${f.engTotal ? row(`Speak English not well or not at all${pct(f.engTotal.est, pTotal)}`, f.engTotal, "english") : ""}
${f.langs.map((l) => row(`· ${l.label}`, l, "english")).join("")}
${f.health.map((c) => row(`${c.label}${pct(c.est, pTotal)}`, c, "health")).join("")}
</table>
${f.deciles.length ? `<h2>Persons by IRSD decile (1 most disadvantaged)</h2><table><tr>${f.deciles.map((d) => `<th class="n">${d.decile}</th>`).join("")}<th>Query · record</th></tr><tr>${f.deciles.map((d) => `<td class="n">${fmt(d.est)}</td>`).join("")}<td class="src">${cell("seifa")}</td></tr></table>` : ""}
${this.priority.length ? (() => {
  const cs = this.clusters();
  return `<h2>Priority SA1s: top 10% in their state for 75+, need for assistance or English not well</h2>
<div class="meta">${cs.reduce((n, c) => n + c.sa1s.length, 0)} SA1s in ${cs.length} clusters of adjacent SA1s · ${cell("priority")}</div>
<table><tr><th>Cluster</th><th class="n">SA1s</th><th>Measures</th><th class="n">Persons inside</th></tr>
${cs.slice(0, 12).map((c) => `<tr><td>${c.n}. ${esc(this.clusterNames.get(c.id) ?? "")} <span class="r">${esc(tail(c.id))}</span></td><td class="n">${c.sa1s.length}</td><td>${esc(c.measures.join(", "))}</td><td class="n">${fmt(c.persons)}</td></tr>`).join("")}
</table>${cs.length > 12 ? `<div class="meta">${cs.length - 12} more clusters in the TriG export</div>` : ""}`;
})() : ""}
<h2>Provenance</h2>
<table class="prov"><tr><th>Step</th><th>Activity</th><th>Plan</th><th>Ran</th></tr>
${keys.flatMap((kk) => { const si = info.get(kk); return si ? [`<tr id="${anchor(kk)}"><td>${esc(si.title)}</td><td>${esc(si.step)}</td><td><a href="${esc(si.href)}">${esc(si.plan)}</a>${si.planHash ? `<br>${esc(si.planHash)}` : ""}</td><td>${esc((si.started ?? "").replace("T", " ").slice(0, 19))} UTC, ${Math.max(0, Date.parse(si.ended ?? "") - Date.parse(si.started ?? ""))} ms</td></tr>`] : []; }).join("")}
</table>
<div class="foot">Census 2021 counts apportioned to the area by Mesh Block persons (ABS, CC BY 4.0). Range: Mesh Blocks wholly inside to every Mesh Block the area touches. The TriG export holds every step as a prov:Activity.</div>
</body></html>`;
  }
}
