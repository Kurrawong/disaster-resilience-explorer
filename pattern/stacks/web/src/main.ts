// Area Brief: the approved mock's screen over the real KG and release, with the stack strip that
// switches the map between engines and sources. The panel code calls only the map adapter
// (adapter.ts) and the KG client (kg.ts).
//
// Query string (the strip and the panel keep it current; a stack change reloads the page with it):
//   engine=maplibre|arcgis  origin=<id>
//   at=xmin,ymin,xmax,ymax  level=sa4|sa3|sa2|sa1|mb|auto  q=  types=sa2,mb  change=  size=<i>
//   area=<layer>:<fid>  sel=<layer>:<fid>  budget=<n> (hits in view above which cells are drawn)
//   overview=cells|areas (above the budget: counts per rHEALPix cell, or per SA2 or SA3 as shading)
//   list=articles|heritage|events (the result list shows that kind of item)  art=<item IRI> (the open item)
//   stat=<dataset>|<column> (the statistic on the map)  smode=share|density|dots|lq|value  slevel=sa1..ste
//   smooth=1  srange=a,b  ssrc=parquet|kg (statistics from the display files or the item-values query)
//   named=<layer>:<code> (an open suburb or council)
//   mode=explore (the search and statistics panel; default the studies menu)  places=aged,schools (on the map)
//   sources=1 (the data sources screen over the panel and map)
//   dev=1 (the stack strip, the dataset count and the query panel; the </> button keeps it in localStorage)
//   env, labels, sqlibUi: read by study.ts and labels.ts, and kept as given
// window.__brief has the state, the metrics and a promise per refresh, for measure/measure.mjs.
// Wrybill's default fonts, bundled with the page (no Google Fonts request).
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./style.css";
import { LEVEL_LABELS } from "../../../web/src/layer-registry.ts";
import type { BBox, FacetValue, FeatureDetail } from "../../../web/src/search-client.ts";
import {
  BOUNDARY_LEVELS, autoLevel, cellResForZoom, detailDrawn, isFeatureRef,
  type FeatureRef, type Level, type MapAdapter, type Metric, type MountContext, type ReleaseManifest, type Shape, type StacksManifest, type Tool,
} from "./adapter.ts";
import { Kg, type AddressDetail, type AddressHit, type AddressScope, type ArticleDetail, type ArticleHit, type ArticleScope, type BriefFilter, type BriefHit } from "./kg.ts";
import { GnafFiles, columnLabel, type GnafRecord } from "./addresses.ts";
import { IdSet } from "../../../web/src/id-set.ts";
import type { Inspector } from "./inspector.ts";
import { ProvenancePanel } from "./provenance.ts";
import { StudyPanel, type TraceStep, fromHazard, fromPoint, fromShape, fromWkt, shapeName, type Cluster, type SituationMap, type StudyInput } from "./study.ts";
import { apportion, areaShare, insideTag, polysOf, shapePolys, type Apportioned } from "./whatshere.ts";
import { AREAS_FETCH, COLOUR_BY, DAMAGE, PLACE_KINDS, csv, forgetStudy, inside, keepStudy, loadStudies, pointOf, studyId, type HazardArea, type PlaceKind, type PlacePoint, type SavedStudy } from "./studyui.ts";
import { STATES, at, cqlFor, newAdvanced, newCond, parentOf, parseAdvanced, pinnedLayer, renderAdvanced, stateIri, type Advanced, type Cond, type Group, type Op } from "./advanced.ts";
import { startCounting } from "./metrics.ts";
import { queryLink, toolArguments } from "./sqlibui.ts";
import { ENGINES, loadOrigins, stackLabel, type Origin, type Stack } from "./stacks.ts";
import { Catalogue, SEQ, StatsData, STAT_LEVELS, TOO_FEW, classOf, classesFor, drawn, modesFor, sampleDots, smoothShares, type Mode, type RegionValue, type Series, type Source as StatSource, type StatLevel } from "./stats.ts";
import { BINS, HIST_W, LEVEL_NAME, histogram, profile, profileOf, shortTitle, statsBar, statsGroup, type ProfileBlock, type StatRow } from "./statsui.ts";
import { SourcesScreen } from "./sources.ts";
import { wireTutorials } from "./tutorials.ts";
import { MEASURES, TravelData, TravelLayer, type AreaTravel, type TravelMeasure } from "./travel.ts";

const params = new URLSearchParams(location.search);
/** Developer controls: ?dev=1, or the </> button, which keeps the choice in this browser. */
const DEV_KEY = "area-brief.dev";
let dev = params.has("dev") ? params.get("dev") === "1" : (() => { try { return localStorage.getItem(DEV_KEY) === "1"; } catch { return false; } })();
/** Query-string keys other modules read at load: syncUrl keeps them as given. */
const KEEP = ["env", "labels", "sqlibUi"];
/** The hazard area the page opened on (?study=<stem>), kept in the URL while its panel is open. */
let studyStem = params.get("study");
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const fmt = (n: number) => n.toLocaleString("en-AU");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const AUSTRALIA: BBox = { xmin: 112, ymin: -44.5, xmax: 154.5, ymax: -9.5 };
const PAGE = 40;

const TYPES: { k: string; plural: string; c: string }[] = [
  { k: "aus", plural: "Australia", c: "--b7" }, { k: "ste", plural: "States", c: "--b6" }, { k: "gccsa", plural: "Capital city areas", c: "--b1" },
  { k: "sa4", plural: "SA4", c: "--b0" }, { k: "sa3", plural: "SA3", c: "--b3" }, { k: "sa2", plural: "SA2", c: "--b2" },
  { k: "sa1", plural: "SA1", c: "--b4" }, { k: "sal", plural: "Suburbs", c: "--b7" }, { k: "lga", plural: "Councils", c: "--b1" },
  { k: "mb", plural: "Mesh Blocks", c: "--b5" },
];
const T = Object.fromEntries(TYPES.map((t, i) => [t.k, { ...t, i }]));
const label = (k: string) => (k === "mb" ? "Mesh Block" : k === "sal" ? "Suburb" : k === "lga" ? "Council" : LEVEL_LABELS[k] ?? k.toUpperCase());
/** Suburbs and councils: name results with no fid, drawn by their Mesh Blocks. */
const NAMED = new Set(["sal", "lga"]);
const SIZE: [number, number | null, string][] = [
  [0, 0.01, "< 0.01"], [0.01, 0.1, "0.01–0.1"], [0.1, 1, "0.1–1"], [1, 10, "1–10"], [10, 100, "10–100"],
  [100, 1000, "100–1k"], [1000, 10000, "1k–10k"], [10000, null, "≥ 10k"],
];
const named = (s: string) => /[^\d\s]/.test(s);
/** The text items beside the regions: one entry per class in the documents index. */
const DOCS = [
  { k: "articles", cls: "https://example.org/asgs/text/def#WikipediaArticle", plural: "Wikipedia articles", one: "Article", many: "articles", c: "--accent" },
  { k: "heritage", cls: "https://example.org/asgs/places/def#HeritagePlace", plural: "Heritage places", one: "Heritage place", many: "places", c: "--b3" },
  { k: "events", cls: "https://example.org/asgs/places/def#DisasterEvent", plural: "Disaster events", one: "Disaster event", many: "events", c: "--b5" },
] as const;
type DocKind = (typeof DOCS)[number]["k"];
const DOC = Object.fromEntries(DOCS.map((d) => [d.k, d])) as Record<DocKind, (typeof DOCS)[number]>;
const docOf = (cls: string) => DOCS.find((d) => d.cls === cls) ?? DOCS[0];
/** The snippet as HTML, with the words of the search marked. */
function markWords(s: string): string {
  const words = S.q.replace(/["*()]/g, " ").split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const html = esc(s);
  return words.length ? html.replace(new RegExp(`(${words.join("|")})`, "gi"), "<mark>$1</mark>") : html;
}
const docPill = (d: (typeof DOCS)[number]) => `<span class="pill" style="color:var(${d.c})">${esc(d.one)}</span>`;
const pill = (t: string) => `<span class="pill" style="color:var(${T[t]?.c ?? "--muted"})">${esc(label(t))}</span>`;

type AreaScope = { kind: "view" } | { kind: "all" } | { kind: "area"; ref: FeatureRef; iri: string; label: string; ancestors: FeatureDetail["ancestors"] } | { kind: "drawn"; shape: Shape; name?: string };

const S = {
  q: params.get("q") ?? "",
  // "Filter to map area" is off by default: the search covers all of Australia (scope=view turns it on).
  scope: (params.get("scope") === "view" ? { kind: "view" } : { kind: "all" }) as AreaScope,
  types: new Set((params.get("types") ?? "").split(",").filter(Boolean)),
  change: new Set((params.get("change") ?? "").split("|").filter(Boolean)),
  states: new Set((params.get("states") ?? "").split(",").filter((c) => STATES.some(([k]) => k === c))),
  size: params.has("size") ? Number(params.get("size")) : (null as number | null),
  sel: null as FeatureRef | null,
  list: (DOCS.some((d) => d.k === params.get("list")) || params.get("list") === "addresses" ? params.get("list") : "regions") as "regions" | "addresses" | DocKind,
  art: params.get("art") as string | null,
  addr: params.get("addr") as string | null,
  level: (params.get("level") as Level | "auto") || "auto",
  tool: null as Tool,
  prov: false,
  dl: false,
  budget: Number(params.get("budget") || 20000),
  overview: (params.get("overview") === "cells" ? "cells" : "areas") as "cells" | "areas",
  adv: parseAdvanced(params.get("adv")) as Advanced | null,
  stat: {
    id: params.get("stat"),
    mode: (params.get("smode") as Mode | null) ?? null,
    level: (params.get("slevel") as StatLevel | null) ?? null,
    smooth: params.get("smooth") === "1",
    range: (params.get("srange")?.split(",").map(Number) as [number, number] | undefined)?.every(Number.isFinite) ? (params.get("srange")!.split(",").map(Number) as [number, number]) : null,
    src: (params.get("ssrc") === "kg" ? "kg" : "parquet") as StatSource,
    sort: "share" as "share" | "lq",
    open: new Set<string>(),
  },
  named: params.get("named"),
  mode: (params.get("mode") === "explore" ? "explore" : params.get("mode") === "new" ? "new" : "study") as LeftTab,
  places: new Set((params.get("places") ?? "").split(",").filter((k) => PLACE_KINDS.some((p) => p.k === k))) as Set<PlaceKind>,
  stack: {
    engine: __ARCGIS__ && params.get("engine") === "arcgis" ? "arcgis" : "maplibre",
    origin: params.get("origin") || "local",
  } as Stack,
};

const app = {
  ready: false,
  metrics: [] as (Metric & { stack: string })[],
  last: {} as Partial<Record<Metric["kind"], Metric>>,
  errors: [] as string[],
  refreshing: Promise.resolve() as Promise<unknown>,
  hitsDone: Promise.resolve() as Promise<unknown>,
  state: S,
  adapter: null as MapAdapter | null,
  kg: null as Kg | null,
  view: { regime: "none" as "none" | "features" | "cells", inView: 0, res: null as number | null },
  addressPoints: null as Record<string, number> | null,
};
(window as unknown as { __brief: typeof app }).__brief = app;
window.addEventListener("error", (e) => app.errors.push(String(e.message || e)));
window.addEventListener("unhandledrejection", (e) => app.errors.push(String((e.reason as Error)?.message || e.reason)));

let adapter: MapAdapter;
let kg: Kg;
let stacksManifest: StacksManifest;
let origins: Origin[] = [];
let hits: BriefHit[] = [];
let total = 0;
let nextCursor: string | null = null;
let facets: Record<string, FacetValue[]> = {};
let detail: (FeatureDetail & { areaKm2?: number | null }) | null = null;
let detailKids: Record<string, FacetValue[]> = {};
let errorText: string | null = null;
let seq = 0;
let articles: ArticleHit[] = [];
let artTotal = 0;
let artSize = PAGE;
let article: ArticleDetail | null = null;
let articleMbs: IdSet | null = null;
let articleText: string | null = null;
let docCounts: Record<string, number> = {};
let textStates: Record<string, number> | null = null;
let regionItems: { kind: DocKind; total: number; hits: ArticleHit[] }[] = [];
let regionViaSa2 = false;
let cat: Catalogue | null = null;
let statsData: StatsData;
/** Statistics rows of the Results facet, by dataset, with counts at the level drawn in view. */
let statRows = new Map<string, StatRow[]>();
let statMatched: string[] | null = null;
/** The region panel's Statistics section: this region, its parent, and the sort. */
let regionStats: { here: Map<string, ProfileBlock>; parent: Map<string, ProfileBlock> | null; parentLabel: string; quality: number } | null = null;
/** Datasets whose region panel blocks show every row. */
const expandedBlocks = new Set<string>();
/** The statistic drawn now, for the histogram, the drag and the top and bottom lists. */
let statView: { s: Series; level: StatLevel; mode: Mode; values: Map<number, RegionValue>; drawnX: Map<number, number>; labels: Map<number, string> } | null = null;
/** Addresses (G-NAF): the count is null when the KG has no addresses tool. */
let gnaf: GnafFiles;
let addrCount: number | null = null;
let addrHits: AddressHit[] = [];
let addrSize = PAGE;
let addrDetail: AddressDetail | null = null;
let addrRecord: GnafRecord | null = null;
let addrMb: FeatureRef | null = null;
/** Address points are read from gnaf.sop.parquet from this zoom. */
const ADDRESS_ZOOM = 14;
/** The open suburb or council (no fid): its detail and its Mesh Blocks. */
/** The study-area workbook beside the map (package dr-study-area-panel). */
let study: StudyPanel;
/** The provenance panel at the foot of the map: study figures and region panel blocks. */
let prov: ProvenancePanel;
const PROV_REPO = "https://github.com/Kurrawong/disaster-resilience-explorer";
/** The data sources screen, made in wire(). */
let sources: SourcesScreen | undefined;
/** The focus map's measure (area-focus: aged75, assistance, english), or null when it is off. */
let focusKind: string | null = null;
const focusRows = new Map<string, Promise<Record<string, string>[]>>();
/** The Travel time layer (pattern/travel/README.md) of the hazard study it is showing, or null when
 *  no hazard study has travel files. Each study's files are in travel/<stem>/ of the stack. */
let travel: TravelLayer | null = null;
/** The Travel time layer of each hazard study with travel files, by stem, in areas/index.json order. */
const travels = new Map<string, TravelLayer>();
/** The Travel time section of the feature panel: the selected SA1 or Mesh Block's travel times under
 *  the layer's scenario, while the layer is on; null otherwise. */
let travelHere: AreaTravel | null = null;
let travelHereSeq = 0;
const FOCUS = [{ k: "aged75", label: "Aged 75+" }, { k: "assistance", label: "Need assistance" }, { k: "english", label: "English not well" }];
let hazards: HazardArea[] = [];
/** Property damage on the map, for an open hazard study whose area has a damage file. */
let damageOn = false;
const damageFiles = new Map<string, Promise<GeoJSON.FeatureCollection | null>>();
let studies: SavedStudy[] = loadStudies();
/** Place points per kind, fetched once (places-points). */
const placePts = new Map<PlaceKind, Promise<PlacePoint[]>>();
/** The places inside the study area: their points by kind, the kind whose list is open, and whether the section is folded. */
/** The study panel moves this element under its header at each render. */
const placeCard = document.getElementById("placecard")!;
const card = { open: null as PlaceKind | null, folded: false, counts: new Map<PlaceKind, PlacePoint[]>(), names: new Map<string, string>() };
let namedHit: { layer: string; code: string; iri: string; label: string; detail: (FeatureDetail & { areaKm2?: number | null }) | null; mbs: IdSet | null } | null = null;

/** What's here for the drawn area (decision drawn-area-whats-here-async-share): whether its panel is
 *  wanted, the level listed, the regions whose box meets the area, and each region's share inside. */
type HereLevel = "lga" | "sa2" | "sa1";
const WH_LEVELS: HereLevel[] = ["lga", "sa2", "sa1"];
const HERE_SIZE = 200;
const wh = {
  open: false,
  level: "sa2" as HereLevel,
  /** The shape and level the rows are for, as JSON. */
  key: "",
  rows: null as BriefHit[] | null,
  total: 0,
  error: null as string | null,
  places: null as Map<PlaceKind, number> | null,
  apportion: null as null | { state: "run" } | { state: "done"; r: Apportioned; names: Map<string, string> } | { state: "fail"; error: string },
};
/** Region shares inside the drawn area, by the shape's JSON and the region's IRI; null when its geometry could not be read. */
const shares = new Map<string, Promise<number | null>>();
const shareNow = new Map<string, number | null>();
/** sqlib's API base, for the stored queries run through /execute. */
let kgApi = "";

// ------------------------------------------------------------------ boot

async function main() {
  await startCounting();
  origins = await loadOrigins();
  const origin = origins.find((o) => o.id === S.stack.origin) ?? origins[0];
  S.stack.origin = origin.id;
  const absu = (u: string) => new URL(u, location.href).href.replace(/\/?$/, "/");
  const data = absu(origin.data), stacks = absu(origin.stacks), api = absu(origin.api).replace(/\/$/, "");
  const [manifest, sm] = await Promise.all([
    fetch(data + "manifest.json").then((r) => r.json() as Promise<ReleaseManifest>),
    fetch(stacks + "stacks.json").then((r) => r.json() as Promise<StacksManifest>),
  ]);
  stacksManifest = sm;
  kgApi = api;
  kg = app.kg = new Kg(api, data + (manifest.provenance?.json ?? "prov.json"));
  prov = new ProvenancePanel($("#prov"), kg, () => study.clearPick(), (iri) => study.describe(iri));
  // The place card and the legend keep above the provenance panel, open, collapsed or hidden.
  new ResizeObserver(() => {
    const h = $("#prov").offsetHeight;
    $("#mapwrap").style.setProperty("--provh", h ? `${h + 10}px` : "0px");
  }).observe($("#prov"));
  study = new StudyPanel($("#study"), api, { item: (iri) => cat?.items.get(iri) }, {
    open: (input) => {
      hideStart();
      prov.setActive(true);
      $("#open-right").hidden = true;
      closeDetail();
      if (studyStem) switchTravel(studyStem);
      followStudyTravel();
      studies = keepStudy(input, studyStem);
      renderCrumb();
      renderLeft();
      void countPlaces();
      void drawDamage();
    },
    rendered: (slot) => slot.replaceWith(placeCard),
    close: () => {
      prov.setActive(false);
      $("#open-right").hidden = !study.current;
      setFocus(null);
      followStudyTravel();
      void drawDamage();
      renderCrumb();
      renderLeft();
      renderCard();
    },
    clusters: (cs) => {
      void drawClusters(cs);
      // A new area or a new run: the focus map of the last one no longer applies.
      if (!cs.length) setFocus(null);
      renderLeft();
    },
    zoom: (c) => zoomCluster(c.n),
    goToPoint: (at) => adapter.goTo(besideStudy({ xmin: at[0] - 0.12, ymin: at[1] - 0.1, xmax: at[0] + 0.12, ymax: at[1] + 0.1 })),
    goToSa1: (sa1) => { const b = situationBoxes.get(sa1); if (b) adapter.goTo(besideStudy(padBox(b))); },
    showClusters: (on) => { clustersOn = on; adapter?.setPriority?.(on ? clusterDrawn.areas : null, on ? clusterDrawn.marks : []); },
    trace: (t) => prov.show(t),
    situation: (m) => void drawSituation(m),
    place: (cb) => {
      placeCentre = cb;
      S.tool = cb ? "point" : null;
      adapter.setTool(S.tool);
      renderTools();
    },
    travel: (stem) => {
      const t = travels.get(stem);
      return t ? { data: t.data, base: `${stacks}travel/${stem}/` } : undefined;
    },
    sitrepsFile: (stem) => hazards.find((h) => h.stem === stem)?.sitreps,
  });
  void fetch("./areas/index.json", AREAS_FETCH).then((r) => (r.ok ? r.json() : []), () => []).then((h: HazardArea[]) => {
    hazards = h;
    renderLeft();
    void loadTravels(stacks + "travel/");
  });
  (app as unknown as { study: StudyPanel }).study = study;
  gnaf = new GnafFiles(stacks + "gnaf/");
  const statsUrl = stacks + "stats/";
  statsData = new StatsData(statsUrl, kg);
  (app as unknown as { stats: StatsData }).stats = statsData;
  const catLoad = Catalogue.load(kg, statsUrl).then((c) => {
    cat = c;
    (app as unknown as { cat: Catalogue }).cat = c;
  }, (e) => app.errors.push(`statistics: ${(e as Error).message}`));
  const at = params.get("at")?.split(",").map(Number);
  const start = at?.length === 4 && at.every(Number.isFinite) ? { xmin: at[0], ymin: at[1], xmax: at[2], ymax: at[3] } : AUSTRALIA;
  // __ARCGIS__ is false in the default build, so the bundler drops the ArcGIS branch and its chunks.
  // "arcgis-engine" is src/arcgis/adapter.ts (vite.config.js, tsconfig.arcgis.json).
  adapter = app.adapter = __ARCGIS__ && S.stack.engine === "arcgis"
    ? new (await import("arcgis-engine")).ArcgisAdapter()
    : new (await import("./maplibre/adapter.ts")).MaplibreAdapter();
  const label = stackLabel(S.stack);
  adapter.on("metrics", (m) => {
    app.metrics.push({ ...m, stack: label });
    app.last[m.kind] = m;
    renderStack();
  });
  adapter.on("view", () => {
    syncUrl();
    scheduleAddressPoints();
    // With "Filter to map area" on, a move does not search again: "Search this area" does.
    if (S.scope.kind === "view") markMoved();
    scheduleHits();
  });
  adapter.on("click", (f) => {
    if (S.tool) return;
    select(f);
  });
  adapter.on("address", (fid) => void kg.addressByFid(fid).then((a) => a && selectAddress(a.iri)));
  adapter.on("place", (iri) => void openPlace(iri));
  adapter.on("cluster", (n) => study.selectCluster(n));
  adapter.on("facility", (i) => {
    if (!travel?.on || travel.measure !== "hospital") return;
    if (travel.picked === i) travel.picked = null;
    else travel.pick(i);
    redraw();
  });
  adapter.on("draw", (shape) => {
    S.scope = { kind: "drawn", shape };
    S.tool = null;
    adapter.setTool(null);
    adapter.setScope(shape);
    renderTools();
    scheduleRefresh();
    openHere();
    if (study.isOpen) { studyStem = null; const inp = fromShape(shape); study.open(inp, false, studyId(inp, null)); }
  });
  adapter.on("menu", (at, px) => openMenu(at, px));
  $("#cmenu").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("[data-m]") as HTMLElement | null;
    const at = menuAt;
    closeMenu();
    if (b?.dataset.m === "here" && at) void whatIsHere(at);
  });
  document.addEventListener("pointerdown", (e) => { if (!$("#cmenu").hidden && !(e.target as HTMLElement).closest("#cmenu")) closeMenu(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#cmenu").hidden) closeMenu(); });
  adapter.on("point", (at) => {
    S.tool = null;
    adapter.setTool(null);
    renderTools();
    if (placeCentre) { const cb = placeCentre; placeCentre = null; cb(at); return; }
    void whatIsHere(at);
  });
  adapter.on("centre", (key) => study.selectCentre(key));
  adapter.on("isolated", (sa1) => study.selectIsolated(sa1));
  const ctx: MountContext = { data, stacks, manifest, stacksManifest: sm, start };
  adapter.setBoundaries(S.level);
  renderStack();
  renderLevels();
  wire();
  ($("#q") as HTMLInputElement).value = S.q;
  await adapter.mount($("#map"), ctx);
  const area = parseRef(params.get("area"));
  if (area) await scopeToArea(area, false);
  const sel = parseRef(params.get("sel"));
  if (sel) await select(sel, false);
  else if (S.art) await selectArticle(S.art, false);
  else if (S.addr) await selectAddress(S.addr, false);
  await catLoad;
  const named = /^(sal|lga):(\w+)$/.exec(S.named ?? "");
  if (named) void selectNamed(named[1], named[2], false);
  // A plain first load opens the demo's hazard study.
  if (!studyStem && ![...params.keys()].some((k) => k !== "dev" && k !== "engine")) studyStem = DEMO_STUDY;
  if (studyStem) void studyHazard(studyStem);
  wireTutorials();
  void drawPlaces();
  renderCrumb();
  app.ready = true;
  await refresh();
}

function parseRef(s: string | null): FeatureRef | null {
  const m = /^(\w+):(\d+)$/.exec(s ?? "");
  return m ? { layer: m[1], fid: Number(m[2]) } : null;
}

function syncUrl() {
  const p = new URLSearchParams();
  const k = S.stack;
  p.set("engine", k.engine);
  p.set("origin", k.origin);
  if (adapter) {
    const b = adapter.view().bbox;
    p.set("at", [b.xmin, b.ymin, b.xmax, b.ymax].map((v) => v.toFixed(4)).join(","));
  }
  p.set("level", S.level);
  if (S.q) p.set("q", S.q);
  if (S.types.size) p.set("types", [...S.types].join(","));
  if (S.change.size) p.set("change", [...S.change].join("|"));
  if (S.states.size) p.set("states", [...S.states].join(","));
  if (S.size != null) p.set("size", String(S.size));
  if (S.scope.kind === "area") p.set("area", `${S.scope.ref.layer}:${S.scope.ref.fid}`);
  if (studyStem && study?.isOpen) p.set("study", studyStem);
  if (S.scope.kind === "view") p.set("scope", "view");
  if (S.sel) p.set("sel", `${S.sel.layer}:${S.sel.fid}`);
  if (S.list !== "regions") p.set("list", S.list);
  if (S.art) p.set("art", S.art);
  if (S.addr) p.set("addr", S.addr);
  if (params.has("budget")) p.set("budget", String(S.budget));
  if (S.overview === "cells") p.set("overview", "cells");
  if (S.adv) p.set("adv", JSON.stringify(S.adv));
  const st = S.stat;
  if (st.id) {
    p.set("stat", st.id);
    if (st.mode) p.set("smode", st.mode);
    if (st.level) p.set("slevel", st.level);
    if (st.smooth) p.set("smooth", "1");
    if (st.range) p.set("srange", st.range.map((v) => Number(v.toPrecision(5))).join(","));
  }
  if (st.src === "kg") p.set("ssrc", "kg");
  if (S.named) p.set("named", S.named);
  if (S.mode !== "study") p.set("mode", S.mode);
  if (S.places.size) p.set("places", [...S.places].join(","));
  if (sources?.isOpen) p.set("sources", "1");
  if (dev) p.set("dev", "1");
  for (const k of KEEP) if (params.has(k)) p.set(k, params.get(k)!);
  history.replaceState(null, "", `?${p}`);
}

// ------------------------------------------------------------------ filter and queries

const active = () => !!(S.q.trim() || S.types.size || S.change.size || S.states.size || S.size != null || cqlFor(S.adv, "features"));

function filter(): BriefFilter {
  const sz = S.size == null ? null : SIZE[S.size];
  return {
    text: S.q,
    // Mesh Blocks are drawn on the map but are not results: their names are codes, and the
    // items tied to them (heritage places, events) list on their own.
    layers: S.types.size ? [...S.types] : RESULT_LAYERS,
    changeLabel: [...S.change],
    area: sz ? [sz[0], sz[1]] : null,
    ancestor: S.scope.kind === "area" ? [S.scope.iri] : [],
    bbox: S.scope.kind === "view" ? adapter.view().bbox : S.scope.kind === "drawn" ? S.scope.shape.bbox : null,
    cql: cqlFor(S.adv, "features") || undefined,
    states: [...S.states].map(stateIri),
  };
}

let refreshTimer = 0;
let hitsTimer = 0;
function scheduleRefresh(ms = 150) {
  clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => void refresh(), ms);
}
function scheduleHits(ms = 100) {
  clearTimeout(hitsTimer);
  hitsTimer = window.setTimeout(() => (app.hitsDone = refreshHits()), ms);
}

let busy = 0;
function setBusy(d: number) {
  busy += d;
  $("#busy").hidden = busy <= 0;
}

/** The map box the list, totals and facets last searched, while "Filter to map area" is on. */
let searchedBox = "";
let moved = false;
const boxKey = (b: BBox) => [b.xmin, b.ymin, b.xmax, b.ymax].map((v) => v.toFixed(4)).join(",");
function markMoved() {
  const was = moved;
  moved = app.ready && boxKey(adapter.view().bbox) !== searchedBox;
  if (moved !== was) renderLeft();
}

/** Counts, facets and the first page of the list, then the map's hits. */
async function refresh(): Promise<void> {
  if (!app.ready) return;
  const my = ++seq;
  searchedBox = boxKey(adapter.view().bbox);
  if (moved) {
    moved = false;
    renderLeft();
  }
  syncUrl();
  kg.docFilter = cqlFor(S.adv, "documents");
  kg.docStates = [...S.states].map(stateIri);
  const f = filter();
  setBusy(1);
  const p = (async () => {
    try {
      const sc = articleScope(f);
      const isDoc = S.list !== "regions" && S.list !== "addresses";
      // The State facet counts what the list shows: regions, or the text type ticked. It runs beside
      // the type counts (pattern/bench/layout/README.md, plan a-fix).
      const [fc, page, counts, arts, matched, addrs, states] = await Promise.all([
        kg.facets(f, "ste"), kg.search(f, PAGE), sc.then((s) => kg.itemCounts(S.q, s)),
        isDoc ? sc.then((s) => kg.articles(S.q, s, artSize, DOC[S.list as DocKind].cls)) : null,
        S.q.trim() && named(S.q) && cat ? kg.matchingItems(S.q).catch(() => [] as string[]) : null,
        kg.addresses(S.q, addressScope(), S.list === "addresses" ? addrSize : 1).catch(() => null),
        isDoc ? sc.then((s) => kg.textStateCounts(S.q, s, DOC[S.list as DocKind].cls)) : null,
      ]);
      if (my !== seq) return;
      textStates = states;
      facets = fc;
      docCounts = counts;
      articles = arts?.hits ?? [];
      artTotal = arts?.total ?? 0;
      addrCount = addrs ? addrs.total : null;
      addrHits = addrs && S.list === "addresses" ? addrs.hits : [];
      hits = page.hits;
      total = page.total;
      nextCursor = page.next;
      statMatched = matched;
      buildStatRows();
      errorText = null;
    } catch (e) {
      if (my !== seq) return;
      errorText = (e as Error).message;
    } finally {
      setBusy(-1);
    }
    renderLeft();
  })();
  app.refreshing = p;
  // The map's hits need only the filter, so they start with the list; the statistics counts read the
  // list's matches and wait for it.
  const mapHits = refreshHits();
  app.hitsDone = Promise.all([mapHits, p.then(() => Promise.all([countStats(), drawAddressPoints()]))]);
  await app.hitsDone;
}

// ------------------------------------------------------------------ statistics

function buildStatRows() {
  statRows = new Map();
  if (!cat) return;
  const c = cat;
  const add = (x: Series) => {
    const l = statRows.get(x.dataset.iri) ?? [];
    if (!l.some((r) => r.s.id === x.id)) l.push({ s: x });
    statRows.set(x.dataset.iri, l);
  };
  if (statMatched) for (const it of statMatched) for (const x of c.forItem(it)) add(x);
  else for (const d of [...c.datasets.values()].sort((a, b) => a.title.localeCompare(b.title))) for (const x of c.ofDataset(d.iri)) add(x);
  const on = S.stat.id ? c.byId.get(S.stat.id) : null;
  if (on && !statRows.get(on.dataset.iri)?.some((r) => r.s.id === on.id)) add(on);
}

const LEVEL_ORDER: StatLevel[] = ["sa1", "sa2", "sa3", "sa4", "ste"];
/** The levels a series can be drawn at from a source: every display level from the files, the published ones from the KG. */
function levelsFor(x: Series, src: StatSource): StatLevel[] {
  if (src === "parquet" || !x.item) return x.levels;
  return x.levels.filter((l) => x.dataset.levels.includes(l));
}
/** The level a series is drawn at: the one picked, else the boundary level at this zoom, else the nearest coarser one it has. */
function statLevelFor(x: Series, src: StatSource): StatLevel {
  const ok = levelsFor(x, src);
  if (S.stat.level && ok.includes(S.stat.level) && x.id === S.stat.id) return S.stat.level;
  const b = chosenLevel(adapter.view().zoom);
  const want = (b === "mb" ? "sa1" : b) as StatLevel;
  const i = LEVEL_ORDER.indexOf(want);
  return LEVEL_ORDER.slice(i).find((l) => ok.includes(l)) ?? ok.at(-1) ?? "sa2";
}
const statSource = (x: Series): StatSource => (S.stat.src === "kg" && x.item ? "kg" : "parquet");

/** The box the statistics count and draw in: the map view, inside the drawn area or the named area's box. */
function statBox(): BBox {
  const v = adapter.view().bbox;
  const sc = S.scope;
  const b = sc.kind === "drawn" ? sc.shape.bbox : sc.kind === "area" ? sc.ref.bbox ?? null : null;
  return (b && intersect(b, v)) || v;
}

const viewFidCache = new Map<string, Promise<IdSet>>();
function viewFids(level: StatLevel, box: BBox): Promise<IdSet> {
  const key = `${level}|${[box.xmin, box.ymin, box.xmax, box.ymax].map((v) => v.toFixed(5)).join(",")}`;
  let p = viewFidCache.get(key);
  if (!p) {
    if (viewFidCache.size > 40) viewFidCache.clear();
    p = kg.viewportFids({ text: "", layers: [level], changeLabel: [], area: null, ancestor: [], bbox: box }, level, 200000);
    viewFidCache.set(key, p);
    p.catch(() => viewFidCache.delete(key));
  }
  return p;
}

let countSeq = 0;
/** Counts of the Statistics rows shown: regions in view where the item is above 0, from the display files. */
async function countStats(): Promise<void> {
  if (!cat || !app.ready) return;
  const my = ++countSeq;
  const shown = [...statRows].flatMap(([ds, l]) => (statMatched || S.stat.open.has(ds) || l.some((r) => r.s.id === S.stat.id) ? l : [])).slice(0, 48);
  if (!shown.length) return;
  const box = statBox();
  try {
    await Promise.all(shown.map(async (r) => {
      const lv = statLevelFor(r.s, "parquet");
      const [ids, vals] = await Promise.all([viewFids(lv, box), statsData.values(r.s, lv, "parquet", box)]);
      let n = 0;
      for (const fid of ids.fids()) if ((vals.get(fid)?.est ?? 0) > 0) n++;
      r.count = { n, level: lv };
    }));
  } catch (e) {
    app.errors.push(`statistics counts: ${(e as Error).message}`);
  }
  if (my === countSeq) renderLeft();
}

let statSeq = 0;
/** Draw the statistic: choropleth (or dots) at its level for the regions in view, the histogram legend and the bar. */
async function refreshStats(): Promise<void> {
  const my = ++statSeq;
  const x = cat?.byId.get(S.stat.id ?? "");
  const bar = $("#statbar"), leg = $("#legend"), cnt = $("#count");
  if (!x || !cat) {
    bar.hidden = true;
    statView = null;
    await adapter.setChoropleth?.(null);
    adapter.setDots?.(null);
    return;
  }
  const src = statSource(x);
  const modes = modesFor(x);
  const mode: Mode = S.stat.mode && modes.includes(S.stat.mode) ? S.stat.mode : modes[0] ?? "value";
  const level = statLevelFor(x, src);
  const box = statBox();
  setBusy(1);
  try {
    useBoundaries(level as Level);
    const [ids, raw] = await Promise.all([viewFids(level, box), statsData.values(x, level, src, box)]);
    let values = raw, m = 0;
    if (S.stat.smooth && level === "sa1" && (mode === "share" || mode === "lq")) {
      const sa2 = await statsData.values(x, "sa2", "parquet", box);
      ({ values, m } = smoothShares(raw, sa2));
    }
    if (my !== statSeq) return;
    const drawnX = new Map<number, number>();
    let tooFew = 0, noData = 0, total = 0, hatched = 0;
    for (const fid of ids.fids()) {
      const v = values.get(fid);
      const d = drawn(x, v, mode);
      if (d == null) noData++;
      else if (Number.isNaN(d)) tooFew++;
      else drawnX.set(fid, d);
      if (v?.est != null && x.measure.kind === "count") total += raw.get(fid)?.est ?? 0;
    }
    const classes = classesFor(x, mode, [...drawnX.values()]);
    const cls = new Map<number, number>(), hatch = new Map<number, number>(), dim = new Set<number>();
    const r = S.stat.range;
    for (const fid of ids.fids()) {
      const d = drawnX.get(fid);
      const v = values.get(fid);
      if (d != null) cls.set(fid, classOf(classes, d));
      else if (v && Number.isNaN(drawn(x, v, mode) as number)) cls.set(fid, -2);
      if (v && v.q >= 2 && (cls.has(fid))) {
        hatch.set(fid, v.q - 1);
        hatched++;
      }
      if (r && (d == null || d < r[0] || d > r[1])) dim.add(fid);
    }
    await adapter.setHits({ mode: "none" });
    await adapter.setChoropleth?.({ layer: level, cls, colors: classes.colors, tooFew: TOO_FEW, hatch, dim, opacity: mode === "dots" ? 0.35 : 0.92 });
    let dots: { per: number } | null = null;
    if (mode === "dots") {
      const [pool, w1] = await Promise.all([statsData.dotPool(box), statsData.regionWeights("sa1")]);
      const chain: Map<number, RegionValue>[] = [];
      for (const l of LEVEL_ORDER.slice(1, LEVEL_ORDER.indexOf(level) + 1)) chain.push(await statsData.regionWeights(l));
      const up = (sa1: number) => {
        let f: number | undefined = sa1;
        let cur = w1;
        for (const next of chain) {
          f = cur.get(f!)?.parent;
          if (f == null || f < 0) return undefined;
          cur = next;
        }
        return f;
      };
      const ds = sampleDots(values, up, pool, (f) => w1.get(f)?.npool ?? 0, adapter.view().bbox);
      if (my !== statSeq) return;
      adapter.setDots?.(ds.xy);
      dots = { per: ds.per };
    } else adapter.setDots?.(null);
    // A decile ties many regions: order ties by the score of the same index, so Top and Bottom are the extremes.
    const scoreOf = x.measure.kind === "decile" ? cat.measuresOf(x).find((m) => m.measure.kind === "score" && m.levels.includes(level)) : null;
    const tie = scoreOf ? await statsData.values(scoreOf, level, "parquet", box).catch(() => null) : null;
    const sorted = [...drawnX].sort((a, b) => b[1] - a[1] || (tie ? (tie.get(b[0])?.est ?? 0) - (tie.get(a[0])?.est ?? 0) : 0));
    const ends = [...sorted.slice(0, 5), ...sorted.slice(-5)].map(([f]) => f);
    const labels = await kg.labels(level, [...new Set(ends)]).catch(() => new Map());
    if (my !== statSeq) return;
    statView = { s: x, level, mode, values, drawnX, labels: new Map([...labels].map(([k, v]) => [k, v.label])) };
    const lab = (f: number) => labels.get(f)?.label ?? String(f);
    const selX = S.sel && S.sel.layer === level ? drawnX.get(S.sel.fid) ?? null : null;
    leg.hidden = false;
    leg.classList.add("stat");
    leg.innerHTML = histogram({
      s: x, mode, level, classes, values: [...drawnX].map(([fid, v]) => ({ fid, x: v })), tooFew, noData, total: x.measure.kind === "count" ? total : null,
      range: S.stat.range, marker: selX, top: sorted.slice(0, 5).map(([fid, v]) => ({ fid, x: v, label: lab(fid) })),
      bottom: sorted.slice(-5).reverse().map(([fid, v]) => ({ fid, x: v, label: lab(fid) })), dots, hatched,
    });
    cnt.hidden = false;
    cnt.textContent = `${fmt(ids.size)} ${LEVEL_NAME[level][1]} in view`;
    app.view = { regime: "features", inView: ids.size, res: null };
    const allowed = new Set(levelsFor(x, src));
    bar.hidden = false;
    bar.innerHTML = statsBar(cat, x, { mode, level, smooth: S.stat.smooth, m, range: S.stat.range }, modes, x.levels, allowed);
  } catch (e) {
    app.errors.push(`statistics: ${(e as Error).message}`);
    cnt.hidden = false;
    cnt.textContent = "Statistics failed";
  } finally {
    setBusy(-1);
  }
}

/** Redraw the map now (the statistics controls), so app.hitsDone is the redraw in progress. */
function redraw() {
  clearTimeout(hitsTimer);
  app.hitsDone = refreshHits();
}

function setStat(id: string | null) {
  if (id) focusKind = null;
  if (id && travel?.on) { travel.setOn(false); void loadTravelHere(); }
  const changed = id !== S.stat.id;
  S.stat.id = id;
  if (changed) {
    S.stat.range = null;
    S.stat.level = null;
    S.stat.mode = null;
  }
  if (!id) {
    $("#legend").classList.remove("stat");
    shadedLevel = null;
    adapter.setBoundaries(S.level);
  }
  syncUrl();
  renderLeft();
  renderDetail();
  app.hitsDone = refreshHits();
}

let hitSeq = 0;
/** The conditions being edited in the Advanced overlay; they apply only on Search. */
let advDraft: Advanced | null = null;

function openAdvanced() {
  advDraft = S.adv ? structuredClone(S.adv) : newAdvanced();
  $("#advpanel").hidden = false;
  renderAdvancedPanel();
}
function closeAdvanced() {
  advDraft = null;
  $("#advpanel").hidden = true;
}
function renderAdvancedPanel() {
  if (!advDraft) return;
  $("#advpanel").innerHTML = renderAdvanced(advDraft);
}
let shadedLevel: Level | null = null;
/** The level the person chose, as drawn at this zoom ("auto" resolved), whatever the shading shows. */
const chosenLevel = (zoom: number): Level => (S.level === "auto" ? autoLevel(zoom) : S.level);
/** Draw these boundaries for the overview, or null for the chosen level. Changes the map only when the target changes. */
function useBoundaries(lv: Level | null) {
  if (lv === shadedLevel) return;
  shadedLevel = lv;
  adapter.setBoundaries(lv ?? S.level);
}
/** Turn the focus map on for a measure, or off. It replaces a statistic chosen under Colour regions by. */
function setFocus(k: string | null) {
  if (k === focusKind) return;
  const was = focusKind;
  focusKind = k;
  if (k && S.stat.id) setStat(null);
  if (k && travel?.on) { travel.setOn(false); void loadTravelHere(); }
  if (!k && was) {
    void adapter.setChoropleth?.(null);
    useBoundaries(null);
    $("#legend").hidden = true;
  }
  renderLeft();
  if (k) { focusFitted = false; redraw(); }
  else if (was) redraw();
}

/** The Travel time layer of each hazard study whose travel files are in the stack, under base<stem>/.
 *  The layer starts on the open hazard study's, else the first. */
async function loadTravels(base: string) {
  const got = await Promise.all(hazards.map(async (h) => {
    const td = new TravelData(`${base}${h.stem}/`);
    return (await td.load().catch(() => false)) ? { stem: h.stem, td } : null;
  }));
  for (const g of got) {
    if (!g) continue;
    const layer = new TravelLayer(g.td, {
      get adapter() { return adapter; },
      legend: $("#legend"),
      useBoundaries,
      level: (z) => (chosenLevel(z) === "mb" && detailDrawn(stacksManifest, "mb", z) ? "mb" : "sa1"),
      busy: setBusy,
      error: (m) => app.errors.push(m),
      total: (lv) => stacksManifest?.files.find((x) => x.path === `display/${lv}-hi.hilbert.parquet`)?.rows,
    });
    // Time to get out first, where the study has boundary crossings.
    layer.measure = g.td.exits.length ? "exit" : "hospital";
    travels.set(g.stem, layer);
  }
  travel = (studyStem && travels.get(studyStem)) || travels.values().next().value || null;
  renderLeft();
}

/** Show the Travel time layer of another hazard study; the scenario and measure carry over when it
 *  is on and the study has that scenario. */
function switchTravel(stem: string | null) {
  const next = stem ? travels.get(stem) : undefined;
  if (!next || next === travel) return;
  const was = travel;
  if (was?.on) {
    was.setOn(false);
    next.setMeasure(next.data.exits.length ? was.measure : "hospital");
    next.scenario = was.scenario;
    next.setOn(true);
  }
  travel = next;
  renderLeft();
  redraw();
  void loadTravelHere();
}

/** Move the map to a hazard area, kept to Australia (a cyclone track starts at sea). */
async function goToHazard(stem: string) {
  const gj = await fetch(`./areas/${stem}.geojson`, AREAS_FETCH).then((r) => (r.ok ? r.json() : null), () => null) as GeoJSON.FeatureCollection | null;
  const g = gj?.features[0]?.geometry;
  if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return;
  const pts = (g.type === "Polygon" ? g.coordinates : g.coordinates.flat()).flat();
  const xs = pts.map((c) => c[0]), ys = pts.map((c) => c[1]);
  const bbox = { xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys) };
  adapter.goTo(intersect(bbox, AUSTRALIA) ?? bbox);
}

/** The open hazard study's damage file (areas/<damage>), or null. */
function damageHazard(): HazardArea | null {
  const h = study?.isOpen && studyStem ? hazards.find((x) => x.stem === studyStem) : undefined;
  return h?.damage ? h : null;
}

function damageFile(h: HazardArea): Promise<GeoJSON.FeatureCollection | null> {
  if (!damageFiles.has(h.stem)) {
    damageFiles.set(h.stem, fetch(`./areas/${h.damage}`, AREAS_FETCH).then((r) => (r.ok ? r.json() : null), () => null));
  }
  return damageFiles.get(h.stem)!;
}

/** Draw the open hazard study's property damage blocks while Property damage is checked. */
async function drawDamage() {
  const h = damageOn ? damageHazard() : null;
  if (!h) return adapter?.setDamage?.(null);
  const fc = await damageFile(h);
  if (damageOn && damageHazard() === h) adapter?.setDamage?.(fc?.features ?? null);
  renderLeft();
}

/** The Travel time layer of the open study: a hazard study with travel files, else none. */
function studyTravel(): TravelLayer | null {
  return (study?.isOpen && studyStem && travels.get(studyStem)) || null;
}

/** Turn the Travel time layer off when the open study is not the one it shows. */
function followStudyTravel() {
  if (travel?.on && travel !== studyTravel()) {
    travel.setOn(false);
    redraw();
    void loadTravelHere();
  }
}

/** Turn the Travel time layer on for a scenario, or off. It replaces a statistic and the focus map. */
function setTravel(id: string | null) {
  if (!travel) return;
  if (id) {
    if (S.stat.id) setStat(null);
    if (focusKind) setFocus(null);
    travel.scenario = id;
    if (!travel.on) travel.setOn(true);
  } else if (travel.on) travel.setOn(false);
  renderLeft();
  redraw();
  void loadTravelHere();
}

/** Show minutes to the nearest hospital or minutes to get out; turns the layer on if it is off. */
function setTravelMeasure(m: TravelMeasure) {
  if (!travel) return;
  travel.setMeasure(m);
  if (!travel.on) return setTravel(travel.scenario);
  renderLeft();
  redraw();
  void loadTravelHere();
}

/** Read the Travel time section for the selected SA1 or Mesh Block, or clear it. */
async function loadTravelHere(): Promise<void> {
  const my = ++travelHereSeq;
  const f = S.sel, t = travel;
  if (!t?.on || !f || (f.layer !== "sa1" && f.layer !== "mb")) {
    t?.showRoute(null);
    if (travelHere) { travelHere = null; renderDetail(); }
    return;
  }
  if (travelHere && (travelHere.level !== f.layer || travelHere.fid !== f.fid || travelHere.scenario !== t.scenario)) {
    travelHere = null;
    t.showRoute(null);
    renderDetail();
  }
  try {
    const r = await t.data.area(f.layer, f.fid, t.scenario);
    if (my !== travelHereSeq) return;
    travelHere = r;
    t.showRoute(r.route);
    renderDetail();
  } catch (e) {
    app.errors.push(`travel time: ${(e as Error).message}`);
  }
}

let focusFitted = false;
/** The focus map (decision demo-focus-map-sa1-density): each SA1 of the study area shaded by the
 *  persons of the measure per km², from the stored query area-focus, in five quantile classes. */
async function drawFocus(): Promise<void> {
  const k = focusKind!, area = study.areaIri;
  if (!area) return;
  const key = `${area}|${k}`;
  let p = focusRows.get(key);
  if (!p) {
    p = study.focus(k);
    focusRows.set(key, p);
    p.catch(() => focusRows.delete(key));
  }
  setBusy(1);
  try {
    const rows = await p;
    if (focusKind !== k) return;
    const regions = rows.filter((r) => r.fid && Number(r.km2) > 0).map((r) => ({ fid: Number(r.fid), d: Number(r.persons) / Number(r.km2), inside: Number(r.inside), r }));
    const pos = regions.map((x) => x.d).filter((d) => d > 0).sort((a, b) => a - b);
    const breaks = [0.2, 0.4, 0.6, 0.8].map((q) => pos[Math.min(pos.length - 1, Math.floor(q * pos.length))] ?? 0);
    const cls = new Map<number, number>();
    for (const x of regions) cls.set(x.fid, x.d <= 0 ? 0 : breaks.filter((b) => x.d > b).length);
    // SA1 boundaries are drawn from zoom 7: first move to where most of the measure's persons are.
    if (!focusFitted && adapter.view().zoom < 7) {
      focusFitted = true;
      const tot = regions.reduce((n, x) => n + x.inside, 0) || 1;
      let cx = 0, cy = 0;
      for (const x of regions) { cx += ((Number(x.r.minLon) + Number(x.r.maxLon)) / 2) * x.inside; cy += ((Number(x.r.minLat) + Number(x.r.maxLat)) / 2) * x.inside; }
      [cx, cy] = [cx / tot, cy / tot];
      adapter.goTo(besideStudy({ xmin: cx - 1.4, xmax: cx + 1.4, ymin: cy - 0.9, ymax: cy + 0.9 }));
      return;
    }
    useBoundaries("sa1");
    await adapter.setHits({ mode: "none" });
    await adapter.setChoropleth?.({ layer: "sa1", cls, colors: SEQ, tooFew: TOO_FEW, hatch: new Map(), dim: new Set(), opacity: 0.85 });
    const label = FOCUS.find((f) => f.k === k)?.label ?? k;
    const num = (n: number) => (n === 0 ? "0" : n >= 100 ? fmt(Math.round(n)) : n >= 1 ? n.toFixed(1) : n.toFixed(2));
    const edges = [0, ...breaks];
    const leg = $("#legend");
    leg.classList.remove("stat");
    leg.hidden = false;
    leg.innerHTML = `<div class="lab"><b>${esc(label)} per km²</b></div>${SEQ.map((c, i) => `<div class="fkey"><i style="background:${c}"></i><span class="num">${i === SEQ.length - 1 ? `over ${num(edges[i])}` : `${num(edges[i])}–${num(breaks[i])}`}</span></div>`).join("")}
      <div class="lab"><span>${fmt(regions.length)} SA1s</span><span class="num" title="Persons inside the study area">${fmt(Math.round(regions.reduce((n, x) => n + x.inside, 0)))}</span></div>`;
  } catch (e) {
    app.errors.push(`focus: ${(e as Error).message}`);
  } finally {
    setBusy(-1);
  }
}

/** The map's hits for the view: features within the budget, cell counts above it. */
async function refreshHits(): Promise<void> {
  const my = ++hitSeq;
  const cnt = $("#count"), leg = $("#legend");
  if (travel?.on && adapter.setChoropleth) return travel.draw();
  if (focusKind && adapter.setChoropleth) return drawFocus();
  if (S.stat.id && cat?.byId.has(S.stat.id) && adapter.setChoropleth) return refreshStats();
  if (statView || !$("#statbar").hidden) await refreshStats();
  leg.classList.remove("stat");
  if (namedHit && !S.art) {
    leg.hidden = true;
    if (!namedHit.mbs) return;
    const v = adapter.view();
    const useMb = detailDrawn(stacksManifest, "mb", v.zoom);
    useBoundaries(useMb ? "mb" : null);
    cnt.hidden = false;
    cnt.textContent = `${fmt(namedHit.mbs.size)} ${label("mb")}s`;
    await adapter.setHits(useMb ? { mode: "features", layer: "mb", ids: namedHit.mbs } : { mode: "none" });
    return;
  }
  if (S.art) {
    leg.hidden = true;
    if (!article) return;
    const v = adapter.view();
    // Mesh Blocks when they are drawn at this zoom, else the SA2s the item touches, drawn as SA2s.
    const useMb = chosenLevel(v.zoom) === "mb" && detailDrawn(stacksManifest, "mb", v.zoom) && !!articleMbs?.size;
    useBoundaries(useMb || chosenLevel(v.zoom) === "sa2" ? null : "sa2");
    const ids = useMb ? articleMbs! : IdSet.fromTsv("fid\n" + article.sa2.map((s) => s.fid).sort((a, b) => a - b).join("\n"));
    const n = useMb ? articleMbs!.size : article.sa2.length;
    cnt.hidden = false;
    cnt.textContent = `${fmt(n)} ${label(useMb ? "mb" : "sa2")}`;
    app.view = { regime: "features", inView: n, res: null };
    await adapter.setHits({ mode: "features", layer: useMb ? "mb" : "sa2", ids });
    return;
  }
  if (!active()) {
    cnt.hidden = true;
    leg.hidden = true;
    app.view = { regime: "none", inView: 0, res: null };
    const v0 = adapter.view();
    // With no search, the SA1 and Mesh Block levels zoomed out show an overview of where those
    // features are: cells by default, or the SA3s or SA2s shaded by how many they hold.
    const l0 = chosenLevel(v0.zoom);
    if (S.overview === "areas" && S.stack.engine === "maplibre" && (l0 === "mb" || l0 === "sa1") && !detailDrawn(stacksManifest, l0, v0.zoom)) {
      setBusy(1);
      try {
        await shadeAreas({ ...filter(), layers: [l0], bbox: v0.bbox }, l0, v0.zoom, my);
      } finally {
        setBusy(-1);
      }
      return;
    }
    useBoundaries(null);
    await adapter.setHits({ mode: "none" });
    return;
  }
  const v = adapter.view();
  const lvBase = chosenLevel(v.zoom);
  const layer = S.types.size === 1 ? [...S.types][0] : pinnedLayer(S.adv) ?? lvBase;
  const base = filter();
  if (NAMED.has(layer)) {
    cnt.hidden = true;
    useBoundaries(null);
    await adapter.setHits({ mode: "none" });
    return;
  }
  const box = base.bbox ? intersect(base.bbox, v.bbox) : v.bbox;
  if (!box) {
    cnt.hidden = false;
    cnt.textContent = "0 in view";
    useBoundaries(null);
    await adapter.setHits({ mode: "none" });
    return;
  }
  const f = { ...base, layers: [layer], bbox: box };
  setBusy(1);
  try {
    const n = await kg.count(f);
    if (my !== hitSeq) return;
    // A level the type filter or the advanced conditions pin down is drawn as that level's
    // boundaries, whatever level Auto would draw at this zoom.
    const pinned = layer !== lvBase && (BOUNDARY_LEVELS as string[]).includes(layer) && (S.types.size === 1 || layer === pinnedLayer(S.adv));
    const drawable = (BOUNDARY_LEVELS as string[]).includes(layer) && detailDrawn(stacksManifest, layer, v.zoom) && (layer === lvBase || pinned);
    cnt.hidden = false;
    const shade = S.overview === "areas" && S.stack.engine === "maplibre" && (layer === "mb" || layer === "sa1" || layer === "sa2");
    if (n && (n > S.budget || !drawable) && shade) {
      await shadeAreas(f, layer, v.zoom, my);
      app.view = { regime: "cells", inView: n, res: null };
      cnt.textContent = `${fmt(n)} ${label(layer)} in view, by ${label(shadedLevel ?? "sa3")}`;
      return;
    }
    if (n && (n > S.budget || !drawable)) {
      const res = adapter.cellRes?.() ?? cellResForZoom(stacksManifest, v.zoom);
      const counts = await kg.cellCounts(f, layer, res);
      if (my !== hitSeq) return;
      app.view = { regime: "cells", inView: n, res };
      cnt.textContent = `${fmt(n)} ${label(layer)} in view, by cell`;
      const vals = counts.map((c) => c.count).sort((a, b) => a - b);
      leg.hidden = !vals.length;
      leg.innerHTML = `Results per cell<div class="ramp">${[0.14, 0.3, 0.48, 0.68, 0.9].map((a) => `<i style="opacity:${a}"></i>`).join("")}</div><div class="lab num"><span>${fmt(vals[0] ?? 0)}</span><span>${fmt(vals.at(-1) ?? 0)}</span></div>`;
      useBoundaries(null);
      await adapter.setHits({ mode: "cells", res, counts });
    } else {
      leg.hidden = true;
      const ids = n ? await kg.viewportFids(f, layer, S.budget) : null;
      if (my !== hitSeq) return;
      app.view = { regime: "features", inView: n, res: null };
      cnt.textContent = `${fmt(n)} ${label(layer)} in view`;
      // No hits, and the chosen level is not drawn at this zoom: SA3 or SA2 outlines, not the cell overview.
      const outline = !n && S.overview === "areas" && S.stack.engine === "maplibre" && (lvBase === "mb" || lvBase === "sa1") && !detailDrawn(stacksManifest, lvBase, v.zoom);
      useBoundaries(outline ? (v.zoom < 8 ? "sa3" : "sa2") : pinned ? (layer as Level) : null);
      await adapter.setHits(ids ? { mode: "features", layer, ids } : { mode: "none" });
    }
  } catch (e) {
    app.errors.push((e as Error).message);
    cnt.hidden = false;
    cnt.textContent = "Map hits failed";
  } finally {
    setBusy(-1);
  }
}

/** Shade the SA3s, or the SA2s from zoom 8, by how many features of the filter each holds. */
async function shadeAreas(f: BriefFilter, layer: string, zoom: number, my: number): Promise<void> {
  const lvl: Level = layer === "sa2" || zoom < 8 ? "sa3" : "sa2";
  const [counts, fids] = await Promise.all([kg.areaCounts(f, layer, lvl), kg.levelFids(lvl)]);
  if (my !== hitSeq) return;
  const vals = counts.map((c) => c.count).sort((a, b) => a - b);
  const leg = $("#legend");
  leg.hidden = !vals.length;
  leg.innerHTML = `${esc(T[layer]?.plural ?? label(layer))} per ${label(lvl)}<div class="ramp">${[0.14, 0.3, 0.48, 0.68, 0.9].map((a) => `<i style="opacity:${a}"></i>`).join("")}</div><div class="lab num"><span>${fmt(vals[0] ?? 0)}</span><span>${fmt(vals.at(-1) ?? 0)}</span></div>`;
  useBoundaries(lvl);
  await adapter.setHits({ mode: "areas", layer: lvl, counts: counts.flatMap((c) => (fids.has(c.area) ? [{ fid: fids.get(c.area)!, count: c.count }] : [])) });
}

function intersect(a: BBox, b: BBox): BBox | null {
  const r = { xmin: Math.max(a.xmin, b.xmin), ymin: Math.max(a.ymin, b.ymin), xmax: Math.min(a.xmax, b.xmax), ymax: Math.min(a.ymax, b.ymax) };
  return r.xmin < r.xmax && r.ymin < r.ymax ? r : null;
}

/** The areas an article must overlap, from the area in force; null is everywhere. */
async function articleScope(f: BriefFilter): Promise<ArticleScope | null> {
  const sc = S.scope;
  if (sc.kind === "area") {
    const lv = sc.ref.layer;
    if (lv === "ste" || lv === "sa4" || lv === "sa3" || lv === "sa2") return { level: lv, iris: [sc.iri] };
    const up = (l: string) => sc.ancestors.find((a) => a.level === l)?.iri;
    const iri = lv === "gccsa" ? up("ste") : up("sa2");
    if (iri) return { level: lv === "gccsa" ? "ste" : "sa2", iris: [iri] };
    return null;
  }
  const b = f.bbox;
  // A box that holds most of Australia counts as everywhere, so articles with no region link count too.
  const ab = (x: BBox) => (x.xmax - x.xmin) * (x.ymax - x.ymin);
  const both = b && intersect(b, AUSTRALIA);
  if (!b || (both && ab(both) >= 0.9 * ab(AUSTRALIA))) return null;
  // The SA2s the box meets, or the SA4s when there are too many SA2s to send in one request.
  const box = { text: "", layers: ["sa2"], changeLabel: [], area: null, ancestor: [], bbox: b };
  // IRIs only: the scope step needs no names.
  const sa2 = await kg.iris(box, 150);
  if (sa2.total <= 150) return { level: "sa2", iris: sa2.iris };
  const sa4 = await kg.iris({ ...box, layers: ["sa4"] }, 120);
  return { level: "sa4", iris: sa4.iris };
}

async function selectArticle(iri: string | null, move = true) {
  if (iri && S.addr) clearAddress();
  S.art = iri;
  article = null;
  articleText = null;
  articleMbs = null;
  if (iri) {
    S.sel = null;
    detail = null;
    adapter.setSelection(null);
  }
  renderDetail();
  renderLeft();
  syncUrl();
  if (!iri) return scheduleHits(0);
  try {
    const [a, mbs] = await Promise.all([kg.article(iri), kg.articleMeshBlocks(iri)]);
    if (S.art !== iri) return;
    article = a;
    articleMbs = mbs;
    articleText = null;
    void kg.itemText(iri).then((txt) => {
      if (S.art !== iri) return;
      articleText = txt;
      renderDetail();
    });
    renderDetail();
    const point = a && docOf(a.type).k !== "articles" && mbs.size === 1;
    if (point) {
      if (S.level !== "mb") setLevel("mb", false);
      const box = move ? (await kg.feature("mb", [...mbs.fids()][0]))?.bbox : null;
      if (S.art === iri && box) {
        const pad = Math.max(0.004, (box.xmax - box.xmin) * 2);
        adapter.goTo({ xmin: box.xmin - pad, ymin: box.ymin - pad, xmax: box.xmax + pad, ymax: box.ymax + pad });
      }
    } else if (S.level !== "sa2" && S.level !== "mb") setLevel("sa2", false);
    if (move && !point && a?.sa2.length) {
      const boxes = (await Promise.all(a.sa2.slice(0, 8).map((s) => kg.feature("sa2", s.fid)))).map((d) => d?.bbox).filter((x): x is BBox => !!x);
      if (S.art === iri && boxes.length) {
        const u = boxes.reduce((u, x) => ({ xmin: Math.min(u.xmin, x.xmin), ymin: Math.min(u.ymin, x.ymin), xmax: Math.max(u.xmax, x.xmax), ymax: Math.max(u.ymax, x.ymax) }));
        const dx = (u.xmax - u.xmin) * 0.6, dy = (u.ymax - u.ymin) * 0.6;
        adapter.goTo({ xmin: u.xmin - dx, ymin: u.ymin - dy, xmax: u.xmax + dx, ymax: u.ymax + dy });
      }
    }
    scheduleHits(0);
  } catch (e) {
    errorText = (e as Error).message;
    renderLeft();
  }
}

async function more() {
  if (S.list === "addresses") {
    addrSize += PAGE;
    const r = await kg.addresses(S.q, addressScope(), addrSize);
    addrHits = r.hits;
    addrCount = r.total;
    return renderLeft();
  }
  if (S.list !== "regions") {
    artSize += PAGE;
    const r = await kg.articles(S.q, await articleScope(filter()), artSize, DOC[S.list].cls);
    articles = r.hits;
    artTotal = r.total;
    return renderLeft();
  }
  if (!nextCursor) return;
  const page = await kg.search(filter(), PAGE, nextCursor);
  hits = hits.concat(page.hits);
  nextCursor = page.next;
  renderLeft();
}

// ------------------------------------------------------------------ selection and scope

/** The region panel's Statistics section: region-statistics for the region and its parent; at SA3 and coarser also the sums in the display files. */
async function loadRegionStats(f: FeatureRef, d: FeatureDetail): Promise<void> {
  regionStats = null;
  if (!cat || !["mb", "sa1", "sa2", "sa3", "sa4", "ste"].includes(f.layer)) return;
  const c = cat;
  const UP: Record<string, string> = { mb: "sa1", sa1: "sa2", sa2: "sa3", sa3: "sa4", sa4: "ste" };
  const up = UP[f.layer];
  const par = up ? d.ancestors.find((a) => a.level === up) : null;
  const lv = f.layer as StatLevel;
  const coarse = lv === "sa3" || lv === "sa4" || lv === "ste";
  const [here, parent, w] = await Promise.all([
    kg.regionStatistics(d.iri), par && !coarse ? kg.regionStatistics(par.iri) : Promise.resolve(null),
    f.layer === "mb" ? Promise.resolve(null) : statsData.regionWeights(lv).catch(() => null),
  ]);
  if (S.sel !== f) return;
  const prof = profileOf(c, here);
  let pprof = parent ? profileOf(c, parent) : null;
  if (coarse) {
    // Census, CABEE, ERP and building approvals are not published at SA3 and coarser: the display files hold their sums.
    const pf = par && w ? w.get(f.fid)?.parent : null;
    const pl = UP[lv] as StatLevel | undefined;
    const keys = [...new Set(c.series.filter((x) => x.levels.includes(lv) && !prof.has(x.dataset.iri)).map((x) => x.dataset.key))];
    pprof = new Map();
    for (const key of keys) {
      const [row, prow] = await Promise.all([statsData.row(key, lv, f.fid), pl && pf != null ? statsData.row(key, pl, pf) : Promise.resolve(null)]);
      const fill = (target: Map<string, ProfileBlock>, r: Record<string, number | null> | null) => {
        if (!r) return;
        const ds = `https://example.org/asgs/stat/dataset/${key}`;
        const b: ProfileBlock = { dataset: ds, items: new Map(), den: r.den == null ? null : { value: Number(r.den), est: true, sources: [] }, src: { kind: "file", file: `${key}-${target === prof ? lv : pl}.parquet` } };
        for (const x of c.series.filter((z) => z.dataset.key === key && z.levels.includes(lv))) {
          const v = r[x.col];
          if (v == null) continue;
          b.items.set(`${x.item ?? ""}|${x.measure.iri}`, { item: x.item ?? "", measure: x.measure.iri, v: { value: Number(v), est: true, sources: [] } });
        }
        if (b.items.size) target.set(ds, b);
      };
      fill(prof, row);
      fill(pprof, prow);
    }
  }
  if (S.sel !== f) return;
  regionStats = { here: prof, parent: pprof, parentLabel: par?.label || (up ? LEVEL_NAME[up][0] : ""), quality: w?.get(f.fid)?.q ?? 1 };
  renderDetail();
}

/** Open the provenance panel on one block of the region panel: the dataset's download, run and job
 *  from provenance-of, then the step that read the figures (the stored query region-statistics, with
 *  its text as run, its results and the observations as RDF, or the display file), then the block. */
async function showBlockSource(ds: string): Promise<void> {
  const b = regionStats?.here.get(ds);
  const x = detail;
  if (!b || !x || !cat) return;
  const title = shortTitle(cat.datasets.get(ds)?.title ?? ds);
  const record = (rows: [string, string | undefined][]) => rows.filter((r): r is [string, string] => !!r[1]);
  let step: TraceStep;
  let iri: string | undefined;
  if (b.src.kind === "kg") {
    const params = { region: x.iri };
    const text = await kg.queryText("region-statistics").catch(() => "");
    // The sqlib UI opens the stored query with this call's arguments carried in the link itself.
    const sqlib = text ? await queryLink("urn:asgs-pattern:query:region-statistics", { backend: "urn:asgs-pattern:backend:fuseki", arguments: toolArguments(text, params) }) : undefined;
    const obs = b.src.obs;
    step = {
      title: "region-statistics", sub: "Stored SPARQL query", kind: "calculated", query: text ? { text, params } : undefined,
      record: record([
        ["Open in sqlib", sqlib],
        ["Results", kg.toolUrl("region-statistics", { ...params, f: "json" })],
        [obs.length ? "Observations, RDF" : "Dataset, RDF", kg.exportRdfUrl(obs.length ? obs.slice(0, 200) : [ds])],
        ["Region", x.iri],
      ]),
    };
    iri = obs[0] ?? ds;
  } else {
    step = {
      title: b.src.file, sub: "Display file, summed from the level below", kind: "calculated",
      record: record([["File", statsData.fileUrl(b.src.file)], ["Built by", `${PROV_REPO}/blob/main/pattern/stats/jobs/display.sql`]]),
    };
    iri = ds;
  }
  prov.show({
    label: title, value: x.label || x.code || "", entities: [ds], ingest: [], derivation: [step],
    result: { title, sub: x.label || x.code, kind: "observed", record: [], iri },
  }, true);
}

/** A hazard area from pattern/study/areas, named by ?study=<stem>, such as yasi-2011: shown and run at once. */
async function studyHazard(stem: string) {
  try {
    studyStem = stem;
    switchTravel(stem);
    showStudy(await fromHazard(stem));
  } catch (e) {
    studyStem = null;
    toast((e as Error).message.slice(0, 120));
  }
}

/** Show a study area on the map as the drawn scope, and open and run its study. */
function showStudy(input: StudyInput) {
  const rings = input.geometry.type === "Polygon" ? [input.geometry.coordinates[0]] : input.geometry.coordinates.map((p) => p[0]);
  const xs = rings.flat().map((c) => c[0]), ys = rings.flat().map((c) => c[1]);
  const bbox = { xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys) };
  // The area is the map's scope, so the results list what is in it. The scope is one ring: of a
  // multipolygon, such as a council with islands, the outer ring with the most vertices.
  const ring = input.geometry.type === "Polygon" ? input.geometry.coordinates[0] : rings.reduce((m, r) => (r.length > m.length ? r : m), rings[0]);
  if (ring?.length) {
    const shape: Shape = { kind: "poly", ring, bbox };
    S.scope = { kind: "drawn", shape, name: input.name };
    adapter.setScope(shape);
    scheduleRefresh();
  }
  // A cyclone track starts at sea: the view keeps to Australia, then to where people live in the area.
  const land = intersect(bbox, AUSTRALIA) ?? bbox;
  study.open(input, true, studyId(input, studyStem));
  adapter.goTo(besideStudy(land));
  void populatedBox(input, land).then((b) => { if (b && study.current === input) adapter.goTo(besideStudy(b)); });
}

/** A box widened to the east by the share of the map the open study panel covers, so the box shows beside it. */
function besideStudy(b: BBox): BBox {
  const mw = $("#mapwrap").clientWidth, pw = study.isOpen ? $("#study").offsetWidth : 0;
  return pw && mw > 2 * pw ? { ...b, xmax: b.xmax + ((b.xmax - b.xmin) * pw) / (mw - pw) } : b;
}

/** The box of the dot pool's points (about one per ten residents) inside the area, from the 1st to the
 *  99th percentile on each axis, so a few outlying points do not widen it; null with under 20 points. */
async function populatedBox(input: StudyInput, within: BBox): Promise<BBox | null> {
  const pool = await statsData.dotPool(within).catch(() => null);
  if (!pool) return null;
  const xs: number[] = [], ys: number[] = [];
  for (const pts of pool.values()) for (let i = 0; i < pts.length; i += 2) {
    const xy: [number, number] = [pts[i], pts[i + 1]];
    if (inside(xy, input.geometry)) { xs.push(xy[0]); ys.push(xy[1]); }
  }
  if (xs.length < 20) return null;
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  const pad = 0.05 * Math.max(q(xs, 0.99) - q(xs, 0.01), q(ys, 0.99) - q(ys, 0.01), 0.02);
  return { xmin: q(xs, 0.01) - pad, ymin: q(ys, 0.01) - pad, xmax: q(xs, 0.99) + pad, ymax: q(ys, 0.99) + pad };
}

/** The start card's examples, one per way into a study (the hazard is the first in areas/index.json). */
/** The hazard study a plain first load opens. */
const DEMO_STUDY = "yasi-2011";
const START = {
  region: { iri: "https://example.org/asgs/ed4/lga/37010", name: "Townsville" },
  address: { iri: "https://example.org/asgs/gnaf/address/GAQLD163249528", name: "835-853 Flinders Street, Townsville", km: 5 },
};

function hideStart() {
  $("#start").hidden = true;
  adapter?.setOutlines?.(null);
}

async function startAddress() {
  setBusy(1);
  try {
    const d = await kg.address(START.address.iri);
    if (d?.point) { studyStem = null; showStudy(fromPoint(`${START.address.name}, ${START.address.km} km`, d.point, START.address.km)); }
    else toast("Address not found");
  } catch (e) {
    toast((e as Error).message.slice(0, 120));
  } finally {
    setBusy(-1);
  }
}

/** The box of each priority cluster on the map, by its number. */
let clusterBoxes = new Map<number, BBox>();
let clusterSeq = 0;
/** The drawn clusters, kept to show again, and whether the study panel shows them (its Priority areas tab). */
let clusterDrawn: { areas: GeoJSON.Feature[]; marks: { n: number; at: [number, number] }[] } = { areas: [], marks: [] };
let clustersOn = true;

/** Draw the study's priority clusters: the Ed4 SA1 with each Ed3 SA1's code, filled, and the cluster's
 *  number at the middle of its box; then name each cluster by the SA2 of its first SA1 (label cache). */
async function drawClusters(cs: Cluster[]) {
  const my = ++clusterSeq;
  clusterBoxes = new Map();
  clusterDrawn = { areas: [], marks: [] };
  adapter?.setPriority?.(null, []);
  if (!cs.length) return;
  const code = (iri: string) => iri.replace(/^.*\//, "");
  const outlines = await kg.sa1Outlines(cs.flatMap((c) => c.sa1s.map(code))).catch(() => []);
  if (my !== clusterSeq) return;
  const of = new Map(outlines.map((o) => [o.code, o]));
  const areas: GeoJSON.Feature[] = [];
  const marks: { n: number; at: [number, number] }[] = [];
  const sa2Of = new Map<string, string>();
  for (const c of cs) {
    let b: BBox | null = null;
    for (const s of c.sa1s) {
      const o = of.get(code(s));
      const g = o ? fromWkt("", o.wkt)?.geometry : null;
      if (!g) continue;
      if (o!.sa2 && !sa2Of.has(c.id)) sa2Of.set(c.id, o!.sa2);
      areas.push({ type: "Feature", properties: { cluster: c.n }, geometry: g });
      for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates) for (const [x, y] of poly[0]) {
        b = b ? { xmin: Math.min(b.xmin, x), ymin: Math.min(b.ymin, y), xmax: Math.max(b.xmax, x), ymax: Math.max(b.ymax, y) } : { xmin: x, ymin: y, xmax: x, ymax: y };
      }
    }
    if (!b) continue;
    clusterBoxes.set(c.n, b);
    marks.push({ n: c.n, at: [(b.xmin + b.xmax) / 2, (b.ymin + b.ymax) / 2] });
  }
  clusterDrawn = { areas, marks };
  if (clustersOn) adapter?.setPriority?.(areas, marks);
  const names = await kg.names.many(sa2Of.values()).catch(() => new Map<string, string>());
  if (my !== clusterSeq) return;
  study.setClusterNames(new Map([...sa2Of].flatMap(([id, sa2]) => (names.get(sa2) ? [[id, names.get(sa2)!]] : []))));
}

/** Where the study panel wants the next point clicked on the map: a new evacuation centre. */
let placeCentre: ((at: [number, number]) => void) | null = null;
let situationSeq = 0;
/** The box of each SA1 the shown sitrep draws, by its Ed3 IRI. */
const situationBoxes = new Map<string, BBox>();
const padBox = (b: BBox): BBox => { const p = Math.max(b.xmax - b.xmin, b.ymax - b.ymin, 0.01) * 0.6; return { xmin: b.xmin - p, ymin: b.ymin - p, xmax: b.xmax + p, ymax: b.ymax + p }; };

/** Draw the shown sitrep: its centres, the picked centre's catchment and the isolated SA1s. */
async function drawSituation(m: SituationMap | null) {
  const my = ++situationSeq;
  if (!m) return adapter?.setSituation?.(null, []);
  const code = (iri: string) => iri.replace(/^.*\//, "");
  const picked = m.centres.find((c) => c.on)?.key ?? "";
  const want = [...m.catchment.map((s) => [s, "catchment", picked]), ...m.isolated.map((s) => [s, "isolated", s])];
  const outlines = want.length ? await kg.sa1Outlines([...new Set(want.map(([s]) => code(s)))]).catch(() => []) : [];
  if (my !== situationSeq) return;
  const of = new Map(outlines.map((o) => [o.code, o]));
  const areas: GeoJSON.Feature[] = want.flatMap(([s, kind, key]) => {
    const o = of.get(code(s));
    const g = o ? fromWkt("", o.wkt)?.geometry : null;
    if (!g) return [];
    let b: BBox | null = null;
    for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates) for (const [x, y] of poly[0]) {
      b = b ? { xmin: Math.min(b.xmin, x), ymin: Math.min(b.ymin, y), xmax: Math.max(b.xmax, x), ymax: Math.max(b.ymax, y) } : { xmin: x, ymin: y, xmax: x, ymax: y };
    }
    if (b) situationBoxes.set(s, b);
    return [{ type: "Feature" as const, properties: { kind, key }, geometry: g }];
  });
  adapter?.setSituation?.(areas, m.centres);
}

function zoomCluster(n: number) {
  const b = clusterBoxes.get(n);
  if (!b) return;
  const pad = Math.max(b.xmax - b.xmin, b.ymax - b.ymin, 0.01) * 0.4;
  adapter.goTo(besideStudy({ xmin: b.xmin - pad, ymin: b.ymin - pad, xmax: b.xmax + pad, ymax: b.ymax + pad }));
}

/** A region as a study area: its polygon from its RDF, weighted and run at once. */
async function studyRegion(iri: string, name: string) {
  setBusy(1);
  try {
    const wkt = await kg.featureWkt(iri);
    const input = wkt ? fromWkt(name || iri.replace(/^.*\//, ""), wkt) : null;
    if (input) { studyStem = null; showStudy(input); }
    else toast("No polygon for this region");
  } catch (e) {
    toast((e as Error).message.slice(0, 120));
  } finally {
    setBusy(-1);
  }
}

/** "What is here", from a right click or the point tool (package dr-search-to-study-area, S6): the
 *  nearest G-NAF address within about 150 m, and the Mesh Block at the point with the ASGS areas it
 *  lies in. The detail panel opens on the SA1, with a row to step to the address or another level. */
interface Here { at: [number, number]; addr: string | null; levels: { level: string; iri: string; label: string; ref?: FeatureRef }[] }
let here: Here | null = null;
const HERE_LEVELS = ["mb", "sa1", "sa2", "sa3", "sa4", "ste"];

async function nearestAddress(at: [number, number]): Promise<string | null> {
  const d = 0.0015, kx = Math.cos((at[1] * Math.PI) / 180);
  const pts = await gnaf.points({ xmin: at[0] - d, ymin: at[1] - d, xmax: at[0] + d, ymax: at[1] + d }, new AbortController().signal).catch(() => null);
  let best: GeoJSON.Feature | null = null, bd = Infinity;
  for (const f of pts ?? []) {
    const [x, y] = (f.geometry as GeoJSON.Point).coordinates;
    const dd = ((x - at[0]) * kx) ** 2 + (y - at[1]) ** 2;
    if (dd < bd && f.id != null) [best, bd] = [f, dd];
  }
  return best ? (await kg.addressByFid(Number(best.id)))?.iri ?? null : null;
}

async function whatIsHere(at: [number, number]) {
  setBusy(1);
  try {
    const [addr, mb] = await Promise.all([nearestAddress(at).catch(() => null), kg.meshBlockAt(at)]);
    const d = mb ? await kg.feature(mb.layer, mb.fid) : null;
    if (!d && !addr) return void toast("No Mesh Block here");
    const levels: Here["levels"] = [];
    if (d && mb) {
      levels.push({ level: "mb", iri: d.iri, label: d.code, ref: mb });
      for (const lv of HERE_LEVELS.slice(1)) {
        const a = d.ancestors.find((x) => x.level === lv);
        if (a) levels.push({ level: lv, iri: a.iri, label: a.label || a.code });
      }
    }
    here = { at, addr, levels };
    adapter.setHere?.(at);
    await hereSelect(levels.some((l) => l.level === "sa1") ? "sa1" : levels.length ? levels[0].level : "addr");
  } finally {
    setBusy(-1);
  }
}

/** Open one level of the point last asked about: "addr", or an ASGS level. */
async function hereSelect(level: string) {
  const h = here;
  if (!h) return;
  if (level === "addr") return void (h.addr && (await selectAddress(h.addr, false)));
  const l = h.levels.find((x) => x.level === level);
  if (!l) return;
  if (!l.ref) {
    const r = await kg.search({ text: l.iri.replace(/^.*\//, ""), layers: [level], changeLabel: [], area: null, ancestor: [], bbox: null }, 20);
    const hit = r.hits.find((x) => x.iri === l.iri);
    if (!hit) return void toast(`${label(level)} not found`);
    l.ref = { layer: hit.layer, fid: hit.fid };
  }
  if (here === h) await select(l.ref, false);
}

/** The level row of "What is here" while the detail shows one of its levels; else forgets the point. */
function hereRow(): string {
  const h = here;
  if (!h) return "";
  const cur = S.addr ? (S.addr === h.addr ? "addr" : null)
    : S.sel ? h.levels.find((l) => l.ref && l.ref.layer === S.sel!.layer && l.ref.fid === S.sel!.fid)?.level ?? null : null;
  if (!cur) {
    here = null;
    adapter.setHere?.(null);
    return "";
  }
  const btn = (v: string, text: string, title: string) => `<button data-a="here" data-v="${v}" aria-pressed="${cur === v}" title="${esc(title)}">${esc(text)}</button>`;
  return `<div class="hererow"><span class="seg" role="group" aria-label="What is here">${
    h.addr ? btn("addr", "Address", "Nearest address") : ""}${
    h.levels.map((l) => btn(l.level, l.level === "mb" ? "MB" : l.level === "ste" ? "State" : l.level.toUpperCase(), `${label(l.level)} ${l.label}`)).join("")}</span></div>`;
}

/** The map's right-click menu at a pixel of the map element. */
function openMenu(at: [number, number], px: [number, number]) {
  const m = $("#cmenu");
  m.innerHTML = `<button data-m="here">What is here</button>`;
  m.hidden = false;
  const w = $("#mapwrap"), x = Math.min(px[0], w.clientWidth - m.offsetWidth - 4), y = Math.min(px[1], w.clientHeight - m.offsetHeight - 4);
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  menuAt = at;
  (m.querySelector("button") as HTMLButtonElement).focus();
}
let menuAt: [number, number] | null = null;
function closeMenu() { $("#cmenu").hidden = true; menuAt = null; }

/** Close whatever the detail panel shows. */
function closeDetail() {
  if (S.addr) void selectAddress(null);
  else if (S.art) void selectArticle(null);
  else if (S.named) closeNamed();
  else if (S.sel) void select(null);
}

/** Open a suburb or council: its detail by code, and its Mesh Blocks drawn as one hit set. */
async function selectNamed(layer: string, code: string, move = true) {
  if (S.addr) clearAddress();
  if (S.art) {
    S.art = null;
    article = null;
    articleMbs = null;
  }
  S.sel = null;
  detail = null;
  regionStats = null;
  adapter.setSelection(null);
  const key = `${layer}:${code}`;
  S.named = key;
  namedHit = { layer, code, iri: `https://example.org/asgs/ed4/${layer}/${code}`, label: code, detail: null, mbs: null };
  renderDetail();
  renderLeft();
  syncUrl();
  try {
    const d = await kg.featureByCode(layer, code);
    if (S.named !== key || !namedHit) return;
    namedHit.detail = d;
    if (d?.iri) namedHit.iri = d.iri;
    if (d?.label) namedHit.label = d.label;
    if (move && d?.bbox) adapter.goTo(d.bbox);
    renderDetail();
    const mbs = await kg.regionMeshBlocks(namedHit.iri);
    if (S.named !== key || !namedHit) return;
    namedHit.mbs = mbs;
    renderDetail();
    scheduleHits(0);
  } catch (e) {
    errorText = (e as Error).message;
    renderLeft();
  }
}

// ------------------------------------------------------------------ addresses

/** Where the address search looks: the area's own field when the index has one, else a box. */
function addressScope(): AddressScope {
  const sc = S.scope;
  if (sc.kind === "view") return { bbox: adapter.view().bbox };
  if (sc.kind === "drawn") return { bbox: sc.shape.bbox };
  if (sc.kind === "area") return ["ste", "sa4", "sa3", "sa2", "sa1", "mb"].includes(sc.ref.layer) ? { layer: sc.ref.layer, iris: [sc.iri] } : { bbox: sc.ref.bbox ?? null };
  return {};
}

/** A box of about 300 m around a point. */
const pointBox = ([x, y]: [number, number]): BBox => ({ xmin: x - 0.003, ymin: y - 0.002, xmax: x + 0.003, ymax: y + 0.002 });

function clearAddress() {
  S.addr = null;
  addrDetail = null;
  addrRecord = null;
  if (addrMb) adapter.setSelection(null);
  addrMb = null;
  scheduleAddressPoints();
}

/** Open an address: the KG stub and its areas, its Mesh Block on the map, then its G-NAF record. */
async function selectAddress(iri: string | null, move = true) {
  if (iri) {
    if (S.art) { S.art = null; article = null; articleMbs = null; }
    if (S.named) { S.named = null; namedHit = null; }
    S.sel = null;
    detail = null;
    adapter.setSelection(null);
  }
  clearAddress();
  S.addr = iri;
  renderDetail();
  renderLeft();
  syncUrl();
  if (!iri) return;
  try {
    const d = await kg.address(iri);
    if (S.addr !== iri) return;
    addrDetail = d;
    renderDetail();
    if (!d) return;
    if (move && d.point) {
      if (S.level !== "mb" && S.level !== "auto") setLevel("mb", false);
      adapter.goTo(pointBox(d.point));
    }
    scheduleAddressPoints(0);
    const code = d.mb.replace(/^.*\//, "");
    const [mbHit, rec] = await Promise.all([
      code ? kg.search({ text: code, layers: ["mb"], changeLabel: [], area: null, ancestor: [], bbox: null }, 5) : null,
      gnaf.record(d.fid).catch(() => null),
    ]);
    if (S.addr !== iri) return;
    addrRecord = rec;
    const h = mbHit?.hits.find((x) => x.code === code);
    if (h) {
      addrMb = { layer: "mb", fid: h.fid };
      const box = (await kg.feature("mb", h.fid))?.bbox;
      if (S.addr !== iri) return;
      adapter.setSelection({ ...addrMb, bbox: box });
    }
    renderDetail();
  } catch (e) {
    errorText = (e as Error).message;
    renderLeft();
  }
}

let addrTimer = 0;
let addrAbort: AbortController | null = null;
function scheduleAddressPoints(ms = 150) {
  clearTimeout(addrTimer);
  addrTimer = window.setTimeout(() => void drawAddressPoints(), ms);
}

/** Address points in view from gnaf.sop.parquet, at street zoom, while the address list or an address is open.
 *  With search text, only the points whose fid addresses-fids returns. */
async function drawAddressPoints(): Promise<void> {
  if (!adapter?.setAddresses || !gnaf) return;
  addrAbort?.abort();
  const v = adapter.view();
  const on = (S.list === "addresses" || !!S.addr) && v.zoom >= ADDRESS_ZOOM;
  if (!on) return adapter.setAddresses(null, null);
  const ac = (addrAbort = new AbortController());
  try {
    const t0 = performance.now();
    const text = S.list === "addresses" ? S.q.trim() : "";
    const [pts, fids] = await Promise.all([
      gnaf.points(v.bbox, ac.signal),
      text ? kg.addressFids(text, addressScope(), 200000, ac.signal) : null,
    ]);
    if (ac.signal.aborted) return;
    const shown = pts && fids ? pts.filter((p) => fids.has(Number(p.id))) : pts;
    adapter.setAddresses(shown, addrDetail?.fid ?? null);
    app.addressPoints = { read: pts?.length ?? 0, drawn: shown?.length ?? 0, ms: Math.round(performance.now() - t0), ...gnaf.lastRead };
  } catch (e) {
    if ((e as Error).name !== "AbortError") app.errors.push(`addresses: ${(e as Error).message}`);
  }
}

function renderAddress(d: HTMLElement) {
  const a = addrDetail;
  const head = `<div class="line"><span class="pill" style="color:var(--b6)">Address</span>${a ? `<span class="mono">${esc(a.iri.replace(/^.*\//, ""))}</span>` : ""}<button class="x" data-a="close" aria-label="Close" title="Close">×</button></div>`;
  if (!a) {
    d.innerHTML = `<div class="dhead">${head}<div class="crumbs">Loading</div></div>`;
    return;
  }
  const lv = (iri: string) => /\/ed4\/(\w+)\//.exec(iri)?.[1] ?? "";
  const ORDER_AREAS = ["ste", "sa4", "sa3", "sa2", "sa1"];
  const up = a.areas.filter((x) => ORDER_AREAS.includes(lv(x.iri))).sort((x, y) => ORDER_AREAS.indexOf(lv(x.iri)) - ORDER_AREAS.indexOf(lv(y.iri)));
  const crumbs = up.map((x) => `<button data-iri="${esc(x.iri)}" data-lv="${lv(x.iri)}">${esc(x.label || x.iri.replace(/^.*\//, ""))}</button>`).join(" › ");
  const named = a.areas.filter((x) => lv(x.iri) === "sal" || lv(x.iri) === "lga")
    .map((x) => `<button class="brow" data-named="${lv(x.iri)}:${esc(x.iri.replace(/^.*\//, ""))}"><span class="nm">${esc(x.label)}</span>${pill(lv(x.iri))}</button>`).join("");
  const mbCode = a.mb.replace(/^.*\//, "");
  let h = `<div class="dhead">${head}<h2>${esc(a.label)}</h2>${crumbs ? `<div class="crumbs">${crumbs}</div>` : ""}
    <div class="acts"><button class="btn" data-a="zoomto" ${a.point ? "" : "disabled"}>Zoom to</button><button class="btn" data-a="copy" title="${esc(a.iri)}">Copy IRI</button></div>
    ${a.point ? `<div class="acts"><span class="seg" role="group" aria-label="Study area round this address">${[1, 5, 20].map((r) => `<button data-a="study-r" data-v="${r}" title="Study area: ${r} km round this address">Study ${r} km</button>`).join("")}</span></div>` : ""}</div>`;
  h += `<div class="sec"><h2>Areas</h2>${addrMb ? `<button class="brow" data-ref="mb:${addrMb.fid}"><span class="nm mono">${esc(mbCode)}</span>${pill("mb")}</button>` : mbCode ? `<div class="brow"><span class="nm mono">${esc(mbCode)}</span>${pill("mb")}</div>` : ""}${named}</div>`;
  const r = addrRecord;
  if (r) {
    const rows: [string, string][] = Object.entries(r).filter(([k, v]) => v != null && v !== "" && k !== "fid").map(([k, v]) => [columnLabel(k), `<span class="${typeof v === "number" ? "num" : ""}">${esc(String(v))}</span>`]);
    h += `<div class="sec"><details class="prov" open><summary>G-NAF record <span class="num">row ${fmt(a.fid)}</span></summary>${kv(rows)}</details></div>`;
  }
  d.innerHTML = h;
}

function closeNamed() {
  S.named = null;
  namedHit = null;
  renderDetail();
  renderLeft();
  syncUrl();
  scheduleHits(0);
}

async function select(f: FeatureRef | null, move = false) {
  if (f && S.addr) clearAddress();
  if (f && S.named) {
    S.named = null;
    namedHit = null;
  }
  if (f && S.art) {
    S.art = null;
    article = null;
    articleMbs = null;
    scheduleHits(0);
  }
  S.sel = f;
  regionItems = [];
  regionStats = null;
  S.prov = false;
  detail = null;
  detailKids = {};
  adapter.setSelection(f);
  renderDetail();
  void loadTravelHere();
  syncUrl();
  if (!f) return;
  try {
    const d = await kg.feature(f.layer, f.fid);
    if (S.sel !== f) return;
    detail = d;
    if (d?.bbox) adapter.setSelection({ ...f, bbox: d.bbox });
    if (move && d?.bbox) {
      adapter.goTo(d.bbox);
      // A fixed level that is not drawn at the new zoom shows only its cell overview: draw by zoom instead.
      if (S.level !== "auto" && !detailDrawn(stacksManifest, S.level, adapter.view().zoom)) setLevel("auto");
    }
    // The map has no boundaries of this level: draw the selection from its WKT.
    if (d && f.layer !== "ste" && !(BOUNDARY_LEVELS as string[]).includes(f.layer) && adapter.setSelectionShape) {
      void kg.featureWkt(d.iri).then((wkt) => {
        const g = wkt ? fromWkt("", wkt)?.geometry : null;
        if (g && S.sel === f) adapter.setSelectionShape!(f, { type: "Feature", properties: {}, geometry: g });
      }).catch((e) => app.errors.push(`selection outline: ${(e as Error).message}`));
    }
    renderDetail();
    if (d) void loadRegionStats(f, d).catch((e) => app.errors.push(`region statistics: ${(e as Error).message}`));
    if (statView) void refreshStats();
    const lv = f.layer;
    const up = lv === "sa1" || lv === "mb" ? d?.ancestors.find((a) => a.level === "sa2")?.iri : null;
    const sc: ArticleScope | null = !d ? null : lv === "ste" || lv === "sa4" || lv === "sa3" || lv === "sa2" ? { level: lv, iris: [d.iri] } : up ? { level: "sa2", iris: [up] } : null;
    if (sc) void Promise.all(DOCS.map((k) => kg.articles("", sc, 6, k.cls))).then((rs) => {
      if (S.sel !== f) return;
      regionItems = rs.map((r, i) => ({ kind: DOCS[i].k, ...r })).filter((r) => r.total);
      regionViaSa2 = !!up;
      renderDetail();
    });
    if (d && f.layer !== "mb") {
      detailKids = await kg.facets({ text: "", layers: [], changeLabel: [], area: null, ancestor: [d.iri], bbox: null });
      if (S.sel !== f) return;
      renderDetail();
    }
  } catch (e) {
    errorText = (e as Error).message;
    renderLeft();
  }
}

const ORDER = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1", "mb"];
const RESULT_LAYERS = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1", "sal", "lga"];

function kidTypes(): string[] {
  const vals = new Map((detailKids.layer ?? []).map((v) => [v.value, v.count]));
  const own = ORDER.indexOf(S.sel?.layer ?? "");
  return ORDER.filter((k) => k !== "mb" && ORDER.indexOf(k) > own && (vals.get(k) ?? 0) > 0);
}


async function scopeToArea(ref: FeatureRef, refreshNow = true) {
  const d = ref.fid === detail?.fid && ref.layer === detail?.layer ? detail : await kg.feature(ref.layer, ref.fid);
  if (!d) return;
  S.scope = { kind: "area", ref: { ...ref, bbox: d.bbox }, iri: d.iri, label: d.label || d.code, ancestors: d.ancestors };
  adapter.setScope({ ...ref, bbox: d.bbox });
  if (d.bbox) adapter.goTo(d.bbox);
  if (refreshNow) scheduleRefresh(0);
}

/** Back to no area: everywhere, or the map view. */
function unscope(to: "all" | "view" = "all") {
  S.scope = { kind: to };
  adapter.setScope(null);
  renderScope();
  scheduleRefresh(0);
}

/** The scope as the search box shows it; a click searches everywhere, or the map view again. */
function renderScope() {
  const sc = S.scope;
  const b = $("#qscope");
  b.textContent = sc.kind === "view" ? "Map area" : sc.kind === "all" ? "Everywhere" : sc.kind === "area" ? sc.label : "Drawn area";
  b.dataset.kind = sc.kind;
  b.title = sc.kind === "all" ? "Filter to map area" : "Search everywhere";
  // A drawn area shows as the chip beside the search box (decision drawn-area-scope-chip).
  const chip = $("#areachip");
  chip.hidden = sc.kind !== "drawn";
  b.hidden = sc.kind === "drawn";
  if (sc.kind === "drawn") {
    const n = `Area: ${sc.name || "Drawn area"}`;
    $("#areachip-open").textContent = n;
    $("#areachip-open").title = n;
  }
}

// ------------------------------------------------------------------ what's here (whatshere.ts)

const drawnShape = () => (S.scope.kind === "drawn" ? S.scope.shape : null);
const shapeKey = () => JSON.stringify(drawnShape());

/** The drawn area's panel shows: wanted, and no region, article or address open over it. */
const hereShown = () => wh.open && !!drawnShape() && !S.sel && !S.named && !S.art && !S.addr;

/** Open What's here for the drawn area, over any region, article or address open in the detail panel. */
function openHere() {
  if (!drawnShape()) return;
  wh.open = true;
  if (S.addr) clearAddress();
  if (S.art) { S.art = null; article = null; articleMbs = null; scheduleHits(0); }
  if (S.named) { S.named = null; namedHit = null; scheduleHits(0); }
  if (S.sel) { S.sel = null; detail = null; adapter.setSelection(null); }
  syncUrl();
  renderDetail();
  renderLeft();
  void loadHere();
}

/** Clear the drawn area: the page goes back to the map view, with no area (the chip's ×). */
function clearDrawn() {
  wh.open = false;
  wh.key = "";
  wh.rows = null;
  wh.places = null;
  wh.apportion = null;
  unscope("view");
  renderDetail();
  renderLeft();
}

/** A region's share of area inside the drawn area: its WKT from the KG, then scanlines in the browser. */
function shareOf(iri: string): Promise<number | null> {
  const shape = drawnShape();
  if (!shape) return Promise.resolve(null);
  const k = `${shapeKey()}|${iri}`;
  let p = shares.get(k);
  if (!p) {
    p = kg.featureWkt(iri).then((wkt) => {
      const g = wkt ? fromWkt("", wkt)?.geometry : null;
      return g ? areaShare(polysOf(g), shapePolys(shape)) : null;
    }).catch(() => null).then((v) => (shareNow.set(k, v), v));
    shares.set(k, p);
  }
  return p;
}
const shareKnown = (iri: string): number | null | undefined => shareNow.get(`${shapeKey()}|${iri}`);

/** The regions of the chosen level whose box meets the drawn area, then their shares, six at a time. */
async function loadHere() {
  const shape = drawnShape();
  if (!shape) return;
  const key = JSON.stringify([shape, wh.level]);
  if (wh.key === key) return;
  // Another shape: its places and statistics are for the old one.
  if (!wh.key.startsWith(`[${JSON.stringify(shape)},`)) { wh.places = null; wh.apportion = null; }
  wh.key = key;
  wh.rows = null;
  wh.error = null;
  renderDetail();
  void countHerePlaces(shape);
  try {
    const r = await kg.search({ text: "", layers: [wh.level], changeLabel: [], area: null, ancestor: [], bbox: shape.bbox }, HERE_SIZE);
    if (wh.key !== key) return;
    wh.rows = r.hits;
    wh.total = r.total;
    renderDetail();
    let i = 0;
    const next = async (): Promise<void> => {
      while (i < r.hits.length && wh.key === key) {
        const h = r.hits[i++];
        await shareOf(h.iri);
        if (wh.key === key && hereShown()) renderHereRow(h.iri);
      }
    };
    await Promise.all(Array.from({ length: 6 }, next));
    if (wh.key !== key) return;
    // Once every share is in, the regions most inside the area come first.
    const v = (h: BriefHit) => shareKnown(h.iri) ?? -1;
    wh.rows = r.hits.slice().sort((a, b) => v(b) - v(a));
    renderDetail();
  } catch (e) {
    if (wh.key !== key) return;
    wh.error = (e as Error).message;
    renderDetail();
  }
}

/** Aged care services and schools inside the drawn area: the place points tested against the shape. */
async function countHerePlaces(shape: Shape) {
  const g = fromShape(shape).geometry;
  const sets = await Promise.all(PLACE_KINDS.map((x) => places(x.k).catch(() => [] as PlacePoint[])));
  if (drawnShape() !== shape) return;
  wh.places = new Map(PLACE_KINDS.map((x, i) => [x.k, sets[i].filter((pt) => inside(pt.xy, g)).length]));
  if (hereShown()) renderDetail();
}

async function runApportion() {
  const sc = S.scope;
  if (sc.kind !== "drawn" || wh.apportion?.state === "run") return;
  const key = shapeKey();
  wh.apportion = { state: "run" };
  renderDetail();
  try {
    const r = await apportion(kgApi, fromShape(sc.shape, sc.name || shapeName(sc.shape)));
    const names = await kg.names.many(r.regions.map((x) => x.sa2));
    if (shapeKey() !== key) return;
    wh.apportion = { state: "done", r, names };
  } catch (e) {
    if (shapeKey() !== key) return;
    wh.apportion = { state: "fail", error: (e as Error).message };
  }
  renderDetail();
}

const pctText = (v: number) => (v >= 0.995 ? "100%" : v > 0 && v < 0.01 ? "<1%" : `${Math.round(v * 100)}%`);

/** A region row's share cell: a pending mark until its geometry is read. */
function pctCell(iri: string): string {
  const v = shareKnown(iri);
  return v === undefined ? `<span class="pct pend" title="Computing">···</span>` : v === null ? `<span class="pct" title="No geometry">–</span>` : `<span class="pct num">${pctText(v)}</span>`;
}

function renderHereRow(iri: string) {
  const el = document.querySelector<HTMLElement>(`#detail [data-hiri="${CSS.escape(iri)}"] .pct`);
  if (el) el.outerHTML = pctCell(iri);
  else renderDetail();
}

function renderHere(d: HTMLElement) {
  const sc = S.scope;
  if (sc.kind !== "drawn") return;
  const name = sc.name || shapeName(sc.shape);
  let h = `<div class="dhead"><div class="dtitle">What's here</div><div class="line"><span class="pill" style="color:var(--accent)">Drawn area</span><button class="x" data-a="here-close" aria-label="Close" title="Close">×</button></div>
    <h2>${esc(name)}</h2><div class="acts"><button class="btn" data-a="area-zoom">Zoom to</button><button class="btn" data-a="study" title="Run the study-area workbook on this area">Study</button></div></div>`;
  h += `<div class="sec"><h2>Regions<span class="sub">Area inside</span></h2><div class="seg here-lv" role="group" aria-label="Level">${WH_LEVELS.map((l) =>
    `<button data-a="here-level" data-v="${l}" aria-pressed="${wh.level === l}">${esc(label(l))}</button>`).join("")}</div>`;
  if (wh.error) h += `<div class="err">${esc(wh.error.slice(0, 160))}<button class="btn" data-a="here-retry">Retry</button></div>`;
  else if (!wh.rows) h += `<div class="crumbs here-wait">Loading</div>`;
  else {
    // Rows whose share came back 0 touch the area's box only.
    const rows = wh.rows.filter((f) => shareKnown(f.iri) !== 0);
    h += rows.length ? `<ul class="rows here">${rows.map((f) => `<li data-hiri="${esc(f.iri)}"><button ${f.fid < 0 ? `data-named="${f.layer}:${esc(f.code)}"` : `data-ref="${f.layer}:${f.fid}"`}><span class="nm ${named(f.label) ? "" : "mono"}">${esc(f.label || f.code)}</span>${pctCell(f.iri)}</button></li>`).join("")}</ul>`
      : `<div class="empty">None</div>`;
    if (wh.total > wh.rows.length) h += `<div class="crumbs">First ${fmt(wh.rows.length)} of ${fmt(wh.total)}</div>`;
  }
  h += `</div>`;
  if (wh.places) {
    h += `<div class="sec"><h2>Inside the area</h2><div class="stats">${PLACE_KINDS.map((x) => `<div class="stat"><b class="num">${fmt(wh.places!.get(x.k) ?? 0)}</b><span>${esc(x.plural)}</span></div>`).join("")}</div></div>`;
  }
  const ap = wh.apportion;
  h += `<div class="sec apportion"><h2>Statistics</h2>`;
  if (!ap) h += `<button class="btn primary" data-a="apportion" title="Census 2021 counts for this area, apportioned from SA1s by Mesh Block persons">Apportion stats</button>`;
  else if (ap.state === "run") h += `<button class="btn" disabled aria-busy="true"><span class="spin"></span>Apportioning</button>`;
  else if (ap.state === "fail") h += `<div class="err">${esc(ap.error.slice(0, 160))}<button class="btn" data-a="apportion">Retry</button></div>`;
  else {
    const r = ap.r;
    if (!r.figures.length) h += `<div class="empty">No persons in this area</div>`;
    else {
      h += `<div class="stats">${r.figures.map((f) => `<div class="stat" title="${esc(`${f.label}: ${fmt(Math.round(f.low))} to ${fmt(Math.round(f.high))}, Mesh Blocks wholly inside to every Mesh Block the area touches`)}"><b class="num">${fmt(Math.round(f.est))}</b><span>${esc(f.label)}</span></div>`).join("")}</div>`;
      h += `<p class="method">Census 2021, weighted by Mesh Block persons · ${fmt(r.sa1s)} SA1s · ${(r.ms / 1000).toFixed(1)} s</p>`;
      const line = (x: Apportioned["regions"][number]) => `<div class="aline" title="${esc(`${fmt(Math.round(x.inside))} of ${fmt(Math.round(x.persons))} Mesh Block persons`)}"><span>${pctText(x.inside / (x.persons || 1))} of ${esc(ap.names.get(x.sa2) || x.sa2.replace(/^.*\//, ""))}</span><span class="num">${fmt(Math.round(x.inside))}</span></div>`;
      const top = r.regions.slice(0, 6), rest = r.regions.slice(6);
      h += `<div class="alines" title="ASGS Edition 3 SA2s, as Census 2021 counts are">${top.map(line).join("")}${rest.length ? `<details><summary>${fmt(rest.length)} more</summary>${rest.map(line).join("")}</details>` : ""}</div>`;
    }
  }
  h += `</div>`;
  d.innerHTML = h;
}

/** Above a region's header while a drawn area is active: the link back, and the region's place against the area. */
function areaBackHtml(iri: string | undefined): { back: string; tag: string } {
  if (!drawnShape() || !iri) return { back: "", tag: "" };
  const v = shareKnown(iri);
  if (v === undefined) void shareOf(iri).then(() => { if ((detail?.iri ?? namedHit?.iri) === iri) renderDetail(); });
  const t = insideTag(v);
  return {
    back: `<button class="aback" data-a="area-open">← Drawn area</button>`,
    tag: v === undefined ? `<span class="atag pend" title="Computing">···</span>` : t ? `<span class="atag${v && v >= 0.995 ? " in" : v && v > 0.005 ? " part" : ""}">${esc(t)}</span>` : "",
  };
}

// ------------------------------------------------------------------ rendering

function renderLeft() {
  renderLevels();
  renderScope();
  document.getElementById("app")?.classList.toggle("mode-study", S.mode === "study");
  if (S.mode === "study") return renderStudyMenu();
  if (S.mode === "new") return renderNewStudy();
  const sc = S.scope;
  let h = `${leftTabs()}<div class="sec"><h2>Area</h2><div class="scope">${
    sc.kind === "view" || sc.kind === "all" ? `<label class="frow mapfilter"><input type="checkbox" data-f="mapfilter" ${sc.kind === "view" ? "checked" : ""}><span>Filter to map area</span></label>` :
    `<span class="chip">${sc.kind === "area" ? `${esc(sc.label)} ${pill(sc.ref.layer)}` :
      sc.name ? esc(sc.name) : sc.shape.kind === "radius" ? `Drawn radius, ${sc.shape.radiusKm.toFixed(1)} km` : sc.shape.kind === "poly" ? "Drawn polygon" : "Drawn box"}<button data-a="unscope" aria-label="Clear area" title="Clear area">×</button></span>`}${
      sc.kind === "drawn" ? ` <button class="btn" data-a="study" title="Run the study-area workbook on this area">Study</button>` : ""}</div>${
      sc.kind === "view" && moved ? `<div class="moved" role="status">Map area has moved. <button class="btn primary" data-a="search-area">Search this area</button></div>` : ""}</div>`;
  if (S.adv) {
    const n = JSON.stringify(S.adv).split('"field"').length - 1;
    h += `<div class="sec"><h2>Advanced</h2><span class="chip">${n} ${n === 1 ? "condition" : "conditions"}<button data-a="adv-edit" title="Edit the conditions">Edit</button><button data-a="adv-off" aria-label="Remove the conditions" title="Remove the conditions">×</button></span></div>`;
  }
  if (errorText) h += `<div class="err">${esc(errorText.slice(0, 160))}<button class="btn" data-a="retry">Retry</button></div>`;
  const tc = new Map((facets.layer ?? []).map((v) => [v.value, v.count]));
  const tMax = Math.max(1, ...tc.values());
  const where = sc.kind === "all" ? "Everywhere" : sc.kind === "view" ? "In map area" : "In this area";
  h += `<div class="sec"><h2>Results<span class="sub">${where}</span></h2><div class="fgrp">Names</div>`;
  for (const t of TYPES) {
    const n = tc.get(t.k) ?? 0;
    if ((t.k === "aus" && !n) || t.k === "mb") continue;
    h += `<label class="frow${n ? "" : " zero"}" style="--bar:var(${t.c})"><input type="checkbox" data-f="types" value="${t.k}" ${S.types.has(t.k) ? "checked" : ""}><span>${t.plural}</span><span class="n num">${fmt(n)}</span><span class="bar" style="width:${Math.sqrt(n / tMax) * 86}%"></span></label>`;
  }
  h += `<div class="fgrp">Text</div>`;
  for (const d of DOCS) {
    const n = docCounts[d.cls] ?? 0;
    h += `<label class="frow${n ? "" : " zero"}" style="--bar:var(${d.c})"><input type="checkbox" data-f="list" value="${d.k}" ${S.list === d.k ? "checked" : ""}><span>${d.plural}</span><span class="n num">${fmt(n)}</span></label>`;
  }
  if (addrCount != null) {
    h += `<div class="fgrp">Addresses</div><label class="frow${addrCount ? "" : " zero"}" style="--bar:var(--b6)"><input type="checkbox" data-f="list" value="addresses" ${S.list === "addresses" ? "checked" : ""}><span>G-NAF addresses</span><span class="n num">${fmt(addrCount)}</span></label>`;
  }
  if (cat && statRows.size) h += `<div class="fgrp">Statistics</div>${statsGroup(cat, statRows, S.stat.open, S.stat.id, !!statMatched)}`;
  h += `</div>`;
  const cc = (facets.changeLabel ?? []).slice().sort((a, b) => b.count - a.count);
  for (const v of S.change) if (!cc.some((c) => c.value === v)) cc.push({ value: v, count: 0 });
  h += `<div class="sec"${cc.length ? "" : " hidden"}><h2>Change since Edition 3</h2>`;
  for (const v of cc) h += `<label class="frow${v.count ? "" : " zero"}"><input type="checkbox" data-f="change" value="${esc(v.value)}" ${S.change.has(v.value) ? "checked" : ""}><span>${esc(v.value)}</span><span class="n num">${fmt(v.count)}</span></label>`;
  h += `</div>`;
  const stc = textStates ?? Object.fromEntries((facets.ancSte ?? []).map((v) => [v.value, v.count]));
  h += `<div class="sec"><h2>State</h2>`;
  for (const [code, name] of STATES) {
    const n = stc[stateIri(code)] ?? 0;
    if (!n && !S.states.has(code)) continue;
    h += `<label class="frow${n ? "" : " zero"}"><input type="checkbox" data-f="state" value="${code}" ${S.states.has(code) ? "checked" : ""}><span>${name}</span><span class="n num">${fmt(n)}</span></label>`;
  }
  h += `</div>`;
  if (S.list === "addresses") {
    const n = addrCount ?? 0;
    h += `<div><div class="reshead"><b class="num">${fmt(n)}</b> ${n === 1 ? "address" : "addresses"}</div>`;
    h += addrHits.length
      ? `<ul class="rows">${addrHits.map((a) => `<li><button data-addr="${esc(a.iri)}" class="${S.addr === a.iri ? "on" : ""}"><span class="nm">${esc(a.label)}</span></button></li>`).join("")}</ul>${
        addrHits.length < n ? `<button class="btn more" data-a="more">Show ${PAGE} more</button>` : ""}`
      : `<div class="empty">${S.q ? `No addresses match “${esc(S.q)}” in this area.` : "No addresses in this area."}${sc.kind !== "all" ? ` <button class="btn" data-a="unscope">Search everywhere</button>` : ""}</div>`;
    $("#left").innerHTML = h + "</div>";
    return;
  }
  if (S.list !== "regions") {
    const dk = DOC[S.list];
    h += `<div><div class="reshead"><b class="num">${fmt(artTotal)}</b> ${dk.many}</div>`;
    h += articles.length
      ? `<ul class="rows">${articles.map((a) => `<li><button data-art="${esc(a.iri)}" class="${S.art === a.iri ? "on" : ""}"><span class="nm">${esc(a.title)}</span>${docPill(dk)}</button></li>`).join("")}</ul>${
        articles.length < artTotal ? `<button class="btn more" data-a="more">Show ${PAGE} more</button>` : ""}`
      : `<div class="empty">${S.q ? `No ${dk.many} match “${esc(S.q)}” in this area.` : `No ${dk.many} in this area.`}${sc.kind !== "all" ? ` <button class="btn" data-a="unscope">Search everywhere</button>` : ""}</div>`;
    $("#left").innerHTML = h + "</div>";
    return;
  }
  h += `<div><div class="reshead"><b class="num">${fmt(total)}</b> ${total === 1 ? "result" : "results"}<div class="menuwrap"><button class="btn" data-a="dl" ${hits.length ? "" : "disabled"} aria-expanded="${S.dl}">Download</button>${S.dl ? `<div class="menu">
    <h3>Table</h3><button data-d="csv">CSV<span>${fmt(hits.length)} listed rows</span></button><h3>Graph</h3><button data-d="ttl">RDF Turtle<span>${fmt(hits.length)} listed rows</span></button></div>` : ""}</div></div>`;
  h += hits.length
    ? `<ul class="rows">${hits.map((f) => `<li><button ${f.fid < 0 ? `data-named="${f.layer}:${esc(f.code)}"` : `data-ref="${f.layer}:${f.fid}"`} class="${(S.sel?.layer === f.layer && S.sel?.fid === f.fid) || S.named === `${f.layer}:${f.code}` ? "on" : ""}"><span class="nm ${named(f.label) ? "" : "mono"}">${esc(f.label || f.code)}</span>${pill(f.layer)}${named(f.label) ? `<span class="ctx mono">${esc(f.code)}</span>` : ""}</button></li>`).join("")}</ul>${
      nextCursor ? `<button class="btn more" data-a="more">Show ${PAGE} more</button>` : ""}`
    : `<div class="empty">${S.q ? `No names match “${esc(S.q)}” in this area.` : "Nothing in this area."}${sc.kind !== "all" ? ` <button class="btn" data-a="unscope">Search everywhere</button>` : ""}</div>`;
  $("#left").innerHTML = h + "</div>";
}

// ------------------------------------------------------------------ studies (package dr-study-layout)

function renderCrumb() {
  $(".brand").innerHTML = `<i></i><button class="crumb" data-a="studies">Disaster Resilience Explorer</button>`;
}

function renderStudyMenu() {
  const cur = study?.current ? studyId(study.current, studyStem) : null;
  // Each study once: the kept ones, then the hazard studies not opened yet.
  const kept = new Set(studies.flatMap((x) => (x.stem ? [x.stem] : [])));
  let h = `${leftTabs()}<div class="sec"><ul class="rows">`;
  h += studies.map((x) => `<li class="srowx"><button data-a="saved" data-v="${esc(x.id)}" class="${x.id === cur ? "on" : ""}"><span class="nm">${esc(x.name)}</span>${x.stem ? `<span class="pill" style="color:var(--b5)">Hazard</span>` : ""}</button><button class="x" data-a="forget" data-v="${esc(x.id)}" aria-label="Remove from the list" title="Remove from the list">×</button></li>`).join("");
  h += hazards.filter((z) => !kept.has(z.stem)).map((z) => `<li><button data-a="hazard" data-v="${esc(z.stem)}"><span class="nm">${esc(z.name)}</span><span class="pill" style="color:var(--b5)">Hazard</span></button></li>`).join("");
  h += `</ul></div><div class="sec"><h2>Show on map</h2>`;
  for (const pk of PLACE_KINDS) h += `<label class="frow" style="--bar:var(${pk.c})"><input type="checkbox" data-f="place" value="${pk.k}" ${S.places.has(pk.k) ? "checked" : ""}><span>${pk.plural}</span></label>`;
  const dh = damageHazard();
  if (dh) {
    h += `<label class="frow" style="--bar:${DAMAGE[0].color}" title="ACT Government 2003_Bushfire_Data: blocks by damage status, with today's G-NAF addresses on them"><input type="checkbox" data-f="damage" ${damageOn ? "checked" : ""}><span>Property damage</span></label>`;
    const fc = damageOn ? damageFiles.get(dh.stem) : undefined;
    if (fc) h += `<ul class="dmg" data-dmg="${esc(dh.stem)}"></ul>`;
  }
  h += `</div><div class="sec"><h2>Colour regions by</h2><div class="seg vert" role="group" aria-label="Colour regions by">`;
  h += [{ id: "", label: "None" }, ...COLOUR_BY].map((c) => `<button data-a="colour" data-v="${esc(c.id)}" aria-pressed="${(S.stat.id ?? "") === c.id}">${esc(c.label)}</button>`).join("");
  h += `</div></div>`;
  if (travel?.available && travel === studyTravel()) {
    const t = travel;
    const ms = t.data.exits.length
      ? `<div class="track" role="group" aria-label="Measure">${MEASURES.map((m) => `<button data-a="travel-measure" data-v="${m.id}" aria-pressed="${t.measure === m.id}">${m.label}</button>`).join("")}</div>` : "";
    h += `<div class="sec"><h2>Travel time</h2>${ms}`;
    h += `<div class="seg vert" role="group" aria-label="Travel time">`;
    h += [{ id: "", label: "None" }, ...t.data.scenarios].map((x) => `<button data-a="travel" data-v="${esc(x.id)}" aria-pressed="${(t.on ? t.scenario : "") === x.id}">${esc(x.label)}</button>`).join("");
    h += `</div></div>`;
  }
  if (study?.isOpen && study.hasResults) {
    h += `<div class="sec"><h2>Focus</h2><div class="seg vert" role="group" aria-label="Focus">`;
    h += [{ k: "", label: "None" }, ...FOCUS].map((f) => `<button data-a="focus" data-v="${f.k}" aria-pressed="${(focusKind ?? "") === f.k}"${f.k ? ` title="${esc(f.label)}: persons per km² in each SA1 of the study area"` : ""}>${esc(f.label)}</button>`).join("");
    h += `</div></div>`;
  }
  $("#left").innerHTML = h;
  void fillDamageLegend();
}

type LeftTab = "study" | "new" | "explore";

function leftTabs(): string {
  const tabs: [LeftTab, string, string][] = [["study", "Studies", "Studies kept in this browser, and the map layers"],
    ["new", "New study", "Start a study of an area of your own"], ["explore", "Explore data", "Search, facets and statistics"]];
  return `<div class="ltabs" role="tablist">${tabs.map(([k, label, tip]) => `<button role="tab" data-a="ltab" data-v="${k}" aria-selected="${S.mode === k}" title="${tip}">${label}</button>`).join("")}<button class="pcol" data-a="left-hide" title="Hide the panel" aria-label="Hide the left panel">«</button></div>`;
}

/** The New study tab: two examples, then an area of one's own. */
function renderNewStudy() {
  const row = (a: string, label: string, kind: string, c: string, tip: string) =>
    `<li><button data-a="${a}" title="${esc(tip)}"><span class="nm">${esc(label)}</span><span class="pill" style="color:var(${c})">${kind}</span></button></li>`;
  let h = `${leftTabs()}<div class="sec"><h2>Examples</h2><ul class="rows">`;
  h += row("start-region", START.region.name, "Council", "--b4", "A council: the study takes its boundary. Any suburb, council or region works the same way.");
  h += row("start-address", `${START.address.name}, ${START.address.km} km`, "Address", "--b6", `An address: the study takes ${START.address.km} km round it. Any G-NAF address works, at 1, 5 or 20 km.`);
  h += `</ul></div><div class="sec"><h2>Your own area</h2><ul class="rows">`;
  h += S.scope.kind === "drawn" && !S.scope.name ? `<li><button data-a="study"><span class="nm">Study the drawn area</span></button></li>`
    : `<li><button data-a="new-draw" title="Draw a polygon on the map; double-click ends it"><span class="nm">Draw an area</span></button></li>`;
  h += `<li><button data-a="new-find" title="Find an address, suburb, council or region, then start a study from its panel"><span class="nm">Address or region</span></button></li></ul></div>`;
  $("#left").innerHTML = h;
}

/** Blocks and today's addresses per damage status, under Property damage. */
async function fillDamageLegend() {
  const ul = document.querySelector<HTMLElement>("#left .dmg");
  const fc = ul ? await damageFiles.get(ul.dataset.dmg!) : null;
  if (!ul || !fc) return;
  const n = new Map(DAMAGE.map((d) => [d.status, { blocks: 0, addresses: 0 }]));
  for (const f of fc.features) {
    const x = n.get(String(f.properties?.status));
    if (x) { x.blocks++; x.addresses += Number(f.properties?.addresses ?? 0); }
  }
  ul.innerHTML = DAMAGE.map((d) => `<li title="${fmt(n.get(d.status)!.blocks)} blocks; ${fmt(n.get(d.status)!.addresses)} G-NAF addresses on them today"><i style="background:${d.color}"></i><span>${d.label}</span><span class="n num">${fmt(n.get(d.status)!.addresses)}</span></li>`).join("");
}

function places(k: PlaceKind): Promise<PlacePoint[]> {
  let p = placePts.get(k);
  if (!p) {
    const cls = PLACE_KINDS.find((x) => x.k === k)!.cls;
    p = kg.placesPoints([cls]).then((rows) => rows.flatMap((r) => { const xy = pointOf(r.wkt); return xy ? [{ iri: r.iri, xy }] : []; }));
    p.catch(() => placePts.delete(k));
    placePts.set(k, p);
  }
  return p;
}

async function drawPlaces() {
  if (!adapter?.setPlaces) return;
  const kinds = PLACE_KINDS.filter((x) => S.places.has(x.k));
  const css = getComputedStyle($("#app"));
  const sets = await Promise.all(kinds.map((x) => places(x.k).catch(() => [] as PlacePoint[])));
  adapter.setPlaces(kinds.flatMap((x, i) => sets[i].map((pt) => ({
    type: "Feature" as const, properties: { iri: pt.iri, color: css.getPropertyValue(x.c).trim() || "#555" },
    geometry: { type: "Point" as const, coordinates: pt.xy },
  }))));
}

/** The places of every kind inside the current study area. */
async function countPlaces() {
  const g = study.current?.geometry;
  if (!g) return;
  const sets = await Promise.all(PLACE_KINDS.map((x) => places(x.k).catch(() => [] as PlacePoint[])));
  if (study.current?.geometry !== g) return;
  card.counts = new Map(PLACE_KINDS.map((x, i) => [x.k, sets[i].filter((pt) => inside(pt.xy, g))]));
  renderCard();
  if (card.open) void renderCardList();
}

/** The places inside the study area, as a section of the study panel under its header. */
function renderCard() {
  const el = placeCard;
  const show = !!study?.current && study.isOpen && card.counts.size > 0;
  el.hidden = !show;
  if (!show) return;
  let h = `<h2><button class="stoggle" data-a="card-fold" aria-expanded="${!card.folded}">${card.folded ? "▸" : "▾"} Inside the area</button></h2>`;
  if (!card.folded) {
    h += PLACE_KINDS.map((x) => `<button class="pcrow${card.open === x.k ? " on" : ""}" data-a="card-open" data-v="${x.k}" style="--bar:var(${x.c})"><span class="num">${fmt(card.counts.get(x.k)?.length ?? 0)}</span><span>${x.plural}</span><span class="chev">›</span></button>`).join("");
    if (card.open) h += `<div class="pclist" id="pclist"></div><button class="btn" data-a="card-csv">CSV</button>`;
  }
  el.innerHTML = h;
}

async function renderCardList() {
  renderCard();
  const k = card.open;
  if (!k) return;
  const pts = card.counts.get(k) ?? [];
  const names = await kg.names.many(pts.map((x) => x.iri));
  for (const [i, n] of names) card.names.set(i, n);
  if (card.open !== k) return;
  const list = document.getElementById("pclist");
  if (!list) return;
  const sorted = pts.slice().sort((a, b) => (names.get(a.iri) ?? "").localeCompare(names.get(b.iri) ?? ""));
  list.innerHTML = sorted.map((x) => `<button data-a="place-go" data-v="${esc(x.iri)}">${esc(names.get(x.iri) || x.iri.replace(/^.*\//, ""))}</button>`).join("") || `<span class="empty">None</span>`;
}

/** A click on a place point: its name, and its list in the card when it is in the study area. */
async function openPlace(iri: string) {
  toast(await kg.names.one(iri) || iri);
  for (const [k, pts] of card.counts) if (pts.some((x) => x.iri === iri)) { card.open = k; card.folded = false; void renderCardList(); }
}

/** Levels the Travel time layer draws on: Mesh Blocks and SA1s (Auto picks between them). */
const TRAVEL_LEVELS = new Set<string>(["mb", "sa1", "auto"]);

function renderLevels() {
  const off = (l: string) => !!travel?.on && !TRAVEL_LEVELS.has(l);
  $("#lvl").innerHTML = [...BOUNDARY_LEVELS, "auto" as const].map((l) => `<button data-l="${l}" aria-pressed="${S.level === l}"${off(l) ? ` disabled title="Travel time is drawn on Mesh Blocks and SA1s"` : ""}>${l === "auto" ? "Auto" : label(l)}</button>`).join("");
}

function renderTools() {
  document.querySelectorAll<HTMLElement>("#tools [data-t]").forEach((b) => b.setAttribute("aria-pressed", String(S.tool === b.dataset.t)));
}

const link = (href: string, text: string) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;
const kv = (rows: [string, string][]) => `<dl class="kv">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const dateText = (s: string) => (s ? new Date(s + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "");

function renderArticle(d: HTMLElement) {
  const a = article;
  const dk = a ? docOf(a.type) : DOCS[0];
  const head = `<div class="line">${docPill(dk)}${a?.attrs.eventType ? `<span class="pill">${esc(a.attrs.eventType)}</span>` : ""}${a?.attrs.vhrNumber ? `<span class="mono">${esc(a.attrs.vhrNumber)}</span>` : ""}<button class="x" data-a="close" aria-label="Close" title="Close">×</button></div>`;
  if (!a) {
    d.innerHTML = `<div class="dhead">${head}<div class="crumbs">Loading</div></div>`;
    return;
  }
  const kind: Record<string, string> = { sal: "Suburb", lga: "Council", mb: "Mesh Block", ste: "State" };
  const where = dk.k === "articles"
    ? a.regions.map((r) => `${esc(r.label)} <span class="pill">${esc(kind[r.kind] ?? r.kind)}</span>`).join(" ")
    : esc(a.attrs.address ?? a.regions.filter((r) => r.kind === "ste").map((r) => `Off ${r.label}`).join(""));
  const open = dk.k === "articles" ? link(a.revision || a.url, "Wikipedia") : dk.k === "heritage" ? link(a.url, "Heritage Database") : link(a.url, "Knowledge Hub");
  let h = `<div class="dhead">${head}<h2>${esc(a.title)}</h2>${where ? `<div class="crumbs">${where}</div>` : ""}
    <div class="acts">${open.replace("<a ", '<a class="btn primary" ')}<button class="btn" data-a="copy" title="${esc(a.iri)}">Copy IRI</button></div></div>`;
  if (a.abstract) h += `<div class="sec"><p class="abs">${esc(a.abstract)}</p></div>`;
  // The full text, fetched for this one item; the search words are marked.
  const body = articleText && articleText !== a.abstract ? articleText : "";
  if (body) {
    const n = body.length;
    h += `<div class="sec"><details class="prov txt"${S.q.trim() ? " open" : ""}><summary>${dk.k === "heritage" ? "Historical notes" : "Text"} <span class="num">${fmt(n)} characters</span></summary><div class="body">${
      body.split(/\n{2,}/).map((p) => `<p>${markWords(p)}</p>`).join("")}</div></details></div>`;
  }
  if (a.impacts.length) {
    const money = (m: string) => /cost|assistance/i.test(m);
    h += `<div class="sec"><h2>Impacts</h2>${kv(a.impacts.map((i) => [i.measure, `<span class="num">${money(i.measure) ? "$" : ""}${fmt(i.amount)}</span>`]))}</div>`;
  }
  if (a.sa2.length) {
    h += `<div class="sec"><h2>SA2</h2>${a.sa2.slice(0, 12).map((s) => `<button class="brow" data-ref="sa2:${s.fid}"><span class="nm">${esc(s.label)}</span></button>`).join("")}${a.sa2.length > 12 ? `<div class="crumbs">${fmt(a.sa2.length - 12)} more</div>` : ""}</div>`;
  }
  const lic = a.license.includes("by-sa/4.0") ? "CC BY-SA 4.0" : a.license.includes("/by/4.0") ? "CC BY 4.0" : a.license.replace(/^https?:\/\//, "");
  if (dk.k === "articles") {
    h += `<div class="sec"><h2>Article</h2>${kv([["Licence", link(a.license, lic)], ["Edited", esc(a.modified.slice(0, 10))], ["Length", `<span class="num">${fmt(a.chars)} characters</span>`]])}</div>`;
  } else if (dk.k === "heritage") {
    const t = a.terms;
    h += `<div class="sec"><h2>Place</h2>${kv([["Registered", esc(dateText(a.attrs.registeredOn ?? ""))], ["Status", esc(a.attrs.status ?? "")],
      ["Themes", esc((t.theme ?? []).join("; "))], ["Categories", esc((t.category ?? []).join("; "))], ["Architects", esc((t.architect ?? []).join("; "))]])}</div>`;
  } else {
    const s = a.attrs.startDate ?? "", e = a.attrs.endDate ?? "";
    h += `<div class="sec"><h2>Event</h2>${kv([["Dates", esc(s === e || !e ? dateText(s) : `${dateText(s)} – ${dateText(e)}`)], ["Licence", lic ? link(a.license, lic) : ""]])}</div>`;
  }
  const linked = a.attrs.linkedBy === "meshBlock" ? "Mesh Block holding the point" : a.attrs.linkedBy === "nearestState" ? "Nearest state to the point" : "";
  const prov: [string, string][] = dk.k === "articles"
    ? [["Revision", link(a.revision, a.revision.replace(/^.*oldid=/, "oldid "))], ["Source", `<span title="${esc(a.source)}">wikimedia/structured-wikipedia, ${esc(a.source.replace(/^.*\//, ""))}</span>`], ["Matched by", a.matchedBy === "qid" ? "Wikidata QID" : esc(a.matchedBy)]]
    : [["Source", link(a.source, a.source.replace(/^https?:\/\//, ""))], ["Linked by", esc(linked)]];
  h += `<div class="sec"><details class="prov" open><summary>Provenance</summary><dl>${prov.filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></details></div>`;
  d.innerHTML = h;
}

function renderDetail() {
  adapter?.setScopeFocus?.(!(drawnShape() && (S.sel || S.named)));
  renderDetailBody();
  const row = hereRow();
  if (row) $("#detail").insertAdjacentHTML("afterbegin", row);
}

function renderDetailBody() {
  const d = $("#detail");
  if (hereShown()) {
    d.hidden = false;
    $("#app").classList.add("has-detail");
    return renderHere(d);
  }
  if (S.addr) {
    d.hidden = false;
    $("#app").classList.add("has-detail");
    return renderAddress(d);
  }
  if (S.art) {
    d.hidden = false;
    $("#app").classList.add("has-detail");
    return renderArticle(d);
  }
  if (S.named && namedHit) {
    d.hidden = false;
    $("#app").classList.add("has-detail");
    const n = namedHit, x = n.detail;
    const crumbs = (x?.ancestors ?? []).filter((a) => a.level !== "aus").map((a) => `<button data-iri="${esc(a.iri)}" data-lv="${a.level}">${esc(a.label || a.code)}</button>`).join(" › ");
    const ab = areaBackHtml(n.iri);
    let h = `<div class="dhead">${ab.back}<div class="dtitle">Map selection</div><div class="line">${pill(n.layer)}<span class="mono">${esc(n.code)}</span><button class="x" data-a="close" aria-label="Close" title="Close">×</button></div>
      <h2>${esc(n.label)}</h2>${ab.tag}${crumbs ? `<div class="crumbs">${crumbs}</div>` : ""}
      <div class="acts"><button class="btn" data-a="zoomto" ${x?.bbox ? "" : "disabled"}>Zoom to</button><button class="btn" data-a="study-region" data-region="${esc(n.iri)}" data-v="${esc(n.label)}" title="Study area: this ${esc(label(n.layer).toLowerCase())}">Study</button><button class="btn" data-a="copy" title="${esc(n.iri)}">Copy IRI</button></div></div>`;
    const area = x?.areaKm2;
    h += `<div class="sec"><div class="stats">${area != null ? `<div class="stat"><b class="num">${area >= 100 ? fmt(Math.round(area)) : area.toFixed(1)}</b><span>km²</span></div>` : ""}${n.mbs ? `<div class="stat"><b class="num">${fmt(n.mbs.size)}</b><span>Mesh Blocks</span></div>` : ""}</div></div>`;
    d.innerHTML = h;
    return;
  }
  const f = S.sel;
  d.hidden = !f;
  $("#app").classList.toggle("has-detail", !!f);
  if (!f) return;
  if (!detail) {
    d.innerHTML = `<div class="dhead"><div class="line">${pill(f.layer)}<button class="x" data-a="close" aria-label="Close" title="Close">×</button></div><div class="crumbs">Loading</div></div>`;
    return;
  }
  const x = detail;
  const crumbs = x.ancestors.filter((a) => a.level !== "aus").map((a) => `<button data-iri="${esc(a.iri)}" data-lv="${a.level}">${esc(a.label || a.code)}</button>`).join(" › ");
  const below = kidTypes();
  const kc = new Map((detailKids.layer ?? []).map((v) => [v.value, v.count]));
  const ab = areaBackHtml(x.iri);
  let h = `<div class="dhead">${ab.back}<div class="dtitle">Map selection</div><div class="line">${pill(x.layer)}${x.code ? `<span class="mono">${esc(x.code)}</span>` : ""}<button class="x" data-a="close" aria-label="Close" title="Close">×</button></div>
    <h2 class="${named(x.label) ? "" : "mono"}">${esc(x.label || x.code)}</h2>${ab.tag}${crumbs ? `<div class="crumbs">${crumbs}</div>` : ""}
    <div class="acts">${below.length ? `<button class="btn primary" data-a="inside">Look inside</button>` : ""}<button class="btn" data-a="zoomto" ${x.bbox ? "" : "disabled"}>Zoom to</button><button class="btn" data-a="study-region" data-region="${esc(x.iri)}" data-v="${esc(x.label || x.code)}" title="Study area: this region">Study</button><button class="btn" data-a="copy" title="${esc(x.iri)}">Copy IRI</button></div></div>`;
  const area = x.areaKm2;
  if (area != null || below.length) {
    h += `<div class="sec"><div class="stats">${area != null ? `<div class="stat"><b class="num">${area >= 100 ? fmt(Math.round(area)) : area.toFixed(area < 1 ? 3 : 1)}</b><span>km²</span></div>` : ""}${
      below.map((t) => `<button class="stat" data-a="kids" data-v="${t}" title="List these"><b class="num">${fmt(kc.get(t) ?? 0)}</b><span>${T[t].plural}</span></button>`).join("")}</div></div>`;
  }
  if (travel?.on && travelHere && travelHere.level === f.layer && travelHere.fid === f.fid) h += travel.areaHtml(travelHere, x.code ?? "");

  if (regionStats && cat && regionStats.here.size) {
    const rs = regionStats;
    h += `<div class="sec"><h2>Statistics<span class="tog"><button data-a="stat-sort" data-v="share" aria-pressed="${S.stat.sort === "share"}">Share</button><button data-a="stat-sort" data-v="lq" aria-pressed="${S.stat.sort === "lq"}" title="Share here over share in Australia, items with at least 10">vs Australia</button></span></h2>
      <div class="ptick">${rs.parent ? `<span><i style="background:var(--b0)"></i>${esc(rs.parentLabel)}</span>` : ""}<span><i style="background:var(--fg)"></i>Australia</span></div></div>`;
    h += profile({ cat, level: x.layer, here: rs.here, parent: rs.parent, parentLabel: rs.parentLabel, quality: rs.quality, sort: S.stat.sort, on: S.stat.id, expanded: expandedBlocks });
  }
  for (const ri of regionItems) {
    const dk = DOC[ri.kind];
    h += `<div class="sec"><h2${regionViaSa2 ? ' title="For the SA2 this area is in"' : ""}>${dk.plural} <span class="num">${fmt(ri.total)}</span></h2>${
      ri.hits.map((a) => `<button class="brow" data-art="${esc(a.iri)}"><span class="nm">${esc(a.title)}</span></button>`).join("")}</div>`;
  }
  h += `<div class="sec"><h2>Boundary</h2><div class="fmt"><a class="btn" href="${esc(kg.exportRdfUrl([x.iri]))}" download="${esc((x.code || x.layer) + ".ttl")}">RDF Turtle</a></div></div>`;
  h += `<div class="sec"><details class="prov" id="fprov" ${S.prov ? "open" : ""}><summary>Provenance</summary><div id="provbody">${S.prov ? provHtml(x) : ""}</div></details></div>`;
  d.innerHTML = h;
}

function provHtml(x: FeatureDetail): string {
  if (!x.provenance.length) return `<p class="crumbs" style="margin:8px 0 0">No provenance rows for ${esc(label(x.layer))}</p>`;
  const groups = new Map<string, string[]>();
  for (const [k, v] of x.provenance) (groups.get(k) ?? groups.set(k, []).get(k)!).push(v);
  const name: Record<string, string> = { Source: "Source", Activity: "Built by", Decision: "Decisions" };
  return `<dl>${[...groups].map(([k, vs]) => `<div><dt>${esc(name[k] ?? k)}</dt>${vs.map((v) => `<dd>${esc(v)}</dd>`).join("")}</div>`).join("")}</dl>`;
}

const mb = (n: number) => (n / 1e6).toFixed(n < 1e6 ? 2 : 1);
function renderStack() {
  const k = S.stack;
  const opt = (v: string, l: string, dis = false) => `<option value="${v}" ${dis ? "disabled" : ""}>${esc(l)}</option>`;
  const p = app.last.paint, d = app.last.draw, hh = app.last.hits;
  const lastRead = [d, hh].filter(Boolean).sort((a, b) => b!.at - a!.at)[0];
  $("#stack").innerHTML = `<label>Engine <select id="s-engine">${ENGINES.map((e) => opt(e.id, e.label)).join("")}</select></label>
    <label title="What the map draws when the hits in view are over the budget or too small to draw">Overview <select id="s-overview"><option value="cells">DGGS cells</option><option value="areas">Area shading</option></select></label>
    <label title="Where the statistics map reads its values">Statistics <select id="s-statsrc"><option value="parquet">Display files</option><option value="kg">item-values query</option></select></label>
    <label>Data from <select id="s-origin">${origins.map((o) => opt(o.id, o.label)).join("")}${origins.some((o) => o.id === "blob") ? "" : opt("blob", "Blob storage", true)}</select></label>
    <div class="m"><span title="Load to first complete map, ${p ? `${mb(p.bytes)} MB data, ${mb(p.codeBytes)} MB code` : "not yet"}">paint <b>${p ? (p.ms / 1000).toFixed(2) + " s" : "…"}</b></span><span title="Last move to complete map">draw <b>${d ? Math.round(d.ms) + " ms" : "–"}</b></span><span title="Hits sent to complete map${hh?.detail?.styled != null ? `, ${fmt(Number(hh.detail.styled))} styled` : ""}">hits <b>${hh ? Math.round(hh.ms) + " ms" : "–"}</b></span><span title="Data read for the last draw or hits">read <b>${lastRead ? mb(lastRead.bytes) : "0.00"} MB</b> / <b>${lastRead?.requests ?? 0}</b> req</span><button class="btn" data-a="copyrun" title="Copy every timing of this page as JSON">Copy</button><button class="btn" data-a="inspect" title="The stored queries behind this page, with their parameters">Queries</button></div>`;
  for (const n of ["engine", "origin"] as const) ($(`#s-${n}`) as HTMLSelectElement).value = k[n];
  ($("#s-overview") as HTMLSelectElement).value = S.overview;
  ($("#s-statsrc") as HTMLSelectElement).value = S.stat.src;
}

function toast(t: string) {
  const n = $("#toast");
  n.textContent = t;
  n.hidden = false;
  clearTimeout((toast as unknown as { t: number }).t);
  (toast as unknown as { t: number }).t = window.setTimeout(() => (n.hidden = true), 1800);
}

// ------------------------------------------------------------------ suggestions

let suggSeq = 0;
let suggTimer = 0;
const stateAt = new Map<string, Promise<string | null>>();
/** Where suggestions rank first (decision demo-search-near-study-first): the open study area's
 *  bbox, else the state under the centre of the map view, else nowhere. */
async function nearScope(): Promise<{ bbox?: BBox; state?: string } | null> {
  const cur = study?.isOpen ? study.current : null;
  if (cur) {
    const xy = JSON.stringify(cur.geometry.coordinates).match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
    const xs = xy.filter((_, i) => i % 2 === 0), ys = xy.filter((_, i) => i % 2 === 1);
    return { bbox: { xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys) } };
  }
  const v = adapter.view();
  if (v.zoom < 5) return null;
  const cx = (v.bbox.xmin + v.bbox.xmax) / 2, cy = (v.bbox.ymin + v.bbox.ymax) / 2;
  const key = `${cx.toFixed(1)},${cy.toFixed(1)}`;
  let p = stateAt.get(key);
  if (!p) {
    p = kg.search({ text: "", layers: ["ste"], changeLabel: [], area: null, ancestor: [], bbox: { xmin: cx - 1e-4, ymin: cy - 1e-4, xmax: cx + 1e-4, ymax: cy + 1e-4 } }, 1)
      .then((r) => (r.hits[0] ? stateIri(r.hits[0].code) : null), () => null);
    stateAt.set(key, p);
  }
  const state = await p;
  return state ? { state } : null;
}

/** Hits near first, then the rest not already listed, up to n. */
function nearFirst<T extends { iri: string }>(near: T[] | undefined, all: T[], n: number): T[] {
  const seen = new Set<string>(), out: T[] = [];
  for (const h of [...(near ?? []), ...all]) if (!seen.has(h.iri) && out.length < n) { seen.add(h.iri); out.push(h); }
  return out;
}

async function suggest() {
  const box = $("#sugg");
  const q = S.q.trim();
  if (!q) return (box.hidden = true);
  const my = ++suggSeq;
  const near = await nearScope();
  if (my !== suggSeq) return;
  const words = /\p{L}{2}/u.test(q);
  const f = { text: q, layers: [], changeLabel: [], area: null, ancestor: [], bbox: null };
  // Addresses too, when the text has a word (package dr-search-to-study-area: an address is two
  // clicks from a study area, its suggestion and a radius).
  const [r, ad, rNear, adNear] = await Promise.all([
    kg.search(f, 7).catch(() => null),
    words ? kg.addresses(q, {}, 3).catch(() => null) : Promise.resolve(null),
    near ? kg.search({ ...f, bbox: near.bbox ?? null, states: near.state ? [near.state] : [] }, 7).catch(() => null) : Promise.resolve(null),
    near && words ? kg.addresses(q, near.bbox ? { bbox: near.bbox } : { layer: "ste", iris: [near.state!] }, 3).catch(() => null) : Promise.resolve(null),
  ]);
  if (my !== suggSeq || !r) return;
  // A code search keeps the exact code only, so its hits stay as they are.
  if (rNear && !/^\d+$/.test(q)) r.hits = nearFirst(rNear.hits, r.hits, 7);
  const addrs = nearFirst(adNear?.hits, ad?.hits ?? [], 3);
  if (!r.hits.length && !addrs.length) return (box.hidden = true);
  box.innerHTML = r.hits.map((f, i) => `<button ${f.fid < 0 ? `data-named="${f.layer}:${esc(f.code)}"` : `data-ref="${f.layer}:${f.fid}"`} class="${i ? "" : "on"}"><span class="${named(f.label) ? "" : "mono"}">${esc(f.label || f.code)}</span>${pill(f.layer)}<span class="ctx mono">${named(f.label) ? esc(f.code) : ""}</span></button>`).join("") +
    (r.total > 7 ? `<button class="all" data-all="1">All ${fmt(r.total)} matches</button>` : "") +
    addrs.map((a, i) => `<button data-addr="${esc(a.iri)}" class="${!r.hits.length && !i ? "on" : ""}"><span>${esc(a.label)}</span><span class="pill" style="color:var(--b6)">Address</span></button>`).join("");
  box.hidden = false;
}

// ------------------------------------------------------------------ events

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Drag a panel's edge to set its width (--left-w, --right-w on #app), for this page view only. */
function wireResize(handle: HTMLElement, prop: "--left-w" | "--right-w", width: (x: number) => number) {
  const app = $("#app");
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add("drag");
    app.classList.add("resizing");
    const move = (m: PointerEvent) => {
      const max = Math.max(280, window.innerWidth * 0.6);
      app.style.setProperty(prop, `${Math.round(Math.min(max, Math.max(240, width(m.clientX))))}px`);
    };
    const up = () => {
      handle.classList.remove("drag");
      app.classList.remove("resizing");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
}

function wire() {
  $("#open-left").addEventListener("click", () => $("#app").classList.remove("left-off"));
  $("#open-right").addEventListener("click", () => { if (study.current) study.open(study.current, false, studyId(study.current, studyStem)); });
  wireResize($("#resize-left"), "--left-w", (x) => x - $("#app").getBoundingClientRect().left);
  wireResize($("#resize-right"), "--right-w", (x) => $("#mapwrap").getBoundingClientRect().right - x);
  // The measurement harness changes S and asks for a refresh with this event.
  window.addEventListener("brief-refresh", () => {
    renderLeft();
    scheduleRefresh(0);
  });
  $("#qscope").addEventListener("click", () => unscope(S.scope.kind === "all" ? "view" : "all"));
  // The inspector brings CodeMirror (about 100 KB gzip): load it on first use, after the map.
  let inspector: Promise<Inspector> | null = null;
  $("#stack").addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest('[data-a="inspect"]')) {
      inspector ??= import("./inspector.ts").then((m) => new m.Inspector($("#inspect"), kg));
      void inspector.then((i) => i.toggle());
    }
  });
  $("#advbtn").addEventListener("click", () => (advDraft ? closeAdvanced() : openAdvanced()));
  // Data sources: the screen covers the panel and the map until the button or Escape closes it.
  sources = new SourcesScreen($("#sources"), () => kg);
  const showSources = (on: boolean, sync = true) => {
    if (on) void sources!.open(); else sources!.close();
    $("#srcbtn").setAttribute("aria-pressed", String(on));
    $("#srcback").hidden = !on;
    $("#app").classList.toggle("sources-open", on);
    // syncUrl reads the map's view, which is not there until the map has mounted.
    if (sync) try { syncUrl(); } catch { /* the address catches up with the next change */ }
  };
  $("#srcbtn").addEventListener("click", () => showSources(!sources!.isOpen));
  $("#srcback").addEventListener("click", () => showSources(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sources!.isOpen && !(e.target as HTMLElement).closest("input, textarea")) showSources(false); });
  // At startup the map is not mounted yet, so the address stays as it was given.
  if (params.get("sources") === "1") showSources(true, false);
  const showDev = () => {
    $("#app").classList.toggle("dev", dev);
    $("#devbtn").setAttribute("aria-pressed", String(dev));
  };
  showDev();
  $("#devbtn").addEventListener("click", () => {
    dev = !dev;
    try { localStorage.setItem(DEV_KEY, dev ? "1" : "0"); } catch { /* blocked: the choice lasts this page */ }
    showDev();
    syncUrl();
  });
  // Theme: light, dark, then system, kept in this browser. index.html applies it before the page
  // draws. The map reads its colours when it mounts, so a change of the colours in force reloads.
  const THEMES = ["system", "light", "dark"] as const;
  const ICONS = {
    system: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/>',
    light: '<circle cx="8" cy="8" r="2.6"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
    dark: '<path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z"/>',
  };
  const themeOf = () => (document.documentElement.dataset.theme as "light" | "dark" | undefined) ?? "system";
  const dark = (t: (typeof THEMES)[number]) => (t === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : t === "dark");
  const showTheme = () => {
    const t = themeOf(), name = t[0].toUpperCase() + t.slice(1);
    const b = $("#themebtn");
    b.innerHTML = `<svg viewBox="0 0 16 16">${ICONS[t]}</svg>`;
    b.title = `Theme: ${name}`;
    b.setAttribute("aria-label", `Theme: ${name}`);
  };
  showTheme();
  $("#themebtn").addEventListener("click", () => {
    const was = themeOf(), next = THEMES[(THEMES.indexOf(was) + 1) % THEMES.length];
    try { localStorage.setItem("area-brief.theme", next); } catch { /* blocked: the choice lasts this page */ }
    if (next === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    showTheme();
    if (dark(next) !== dark(was)) location.reload();
  });
  const q = $("#q") as HTMLInputElement;
  q.addEventListener("input", () => {
    S.q = q.value;
    if (S.mode === "explore") scheduleRefresh(250);
    clearTimeout(suggTimer);
    suggTimer = window.setTimeout(() => void suggest(), 150);
  });
  q.addEventListener("focus", () => void suggest());
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const on = $("#sugg .on") as HTMLElement | null;
      if (!$("#sugg").hidden && on && /^\d+$/.test(S.q.trim())) on.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      $("#sugg").hidden = true;
    }
    if (e.key === "Escape") $("#sugg").hidden = true;
  });
  $("#sugg").addEventListener("mousedown", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    e.preventDefault();
    $("#sugg").hidden = true;
    const ref = parseRef(b.dataset.ref ?? null);
    if (ref) {
      if ((BOUNDARY_LEVELS as string[]).includes(ref.layer)) setLevel(ref.layer as Level);
      void select(ref, true);
    } else if (b.dataset.named) {
      const [l, c] = b.dataset.named.split(":");
      void selectNamed(l, c);
    } else if (b.dataset.addr) void selectAddress(b.dataset.addr);
  });
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest(".search")) $("#sugg").hidden = true;
    if (S.dl && !t.closest(".menuwrap")) {
      S.dl = false;
      renderLeft();
    }
  });
  $("#app").addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.adv && advDraft) {
      const path = t.dataset.p ?? "";
      if (t.dataset.adv === "field") {
        const [g, i] = parentOf(advDraft, path);
        g.items[i] = newCond(t.value);
      } else {
        const c = at(advDraft, path) as Cond;
        if (t.dataset.adv === "op") c.op = t.value as Op;
        else c.value = t.value;
      }
      renderAdvancedPanel();
      return;
    }
    if (t.dataset.f === "mapfilter") {
      unscope(t.checked ? "view" : "all");
      return;
    }
    if (t.dataset.a === "stat-measure") {
      setStat(t.value);
      return;
    }
    if (t.dataset.a === "stat-smooth") {
      S.stat.smooth = t.checked;
      syncUrl();
      redraw();
      return;
    }
    if (t.id === "s-statsrc") {
      S.stat.src = t.value === "kg" ? "kg" : "parquet";
      syncUrl();
      redraw();
      return;
    }
    if (t.dataset.f === "damage") {
      damageOn = t.checked;
      void drawDamage();
      return;
    }
    if (t.dataset.f === "place") {
      const k = t.value as PlaceKind;
      if (t.checked) S.places.add(k);
      else S.places.delete(k);
      syncUrl();
      void drawPlaces();
      return;
    }
    if (t.dataset.f === "state") {
      if (t.checked) S.states.add(t.value);
      else S.states.delete(t.value);
      scheduleRefresh(0);
      return;
    }
    if (t.dataset.f === "list") {
      S.list = t.checked ? (t.value as DocKind | "addresses") : "regions";
      artSize = PAGE;
      addrSize = PAGE;
      articles = [];
      artTotal = 0;
      scheduleRefresh(0);
    } else if (t.dataset.f === "types" || t.dataset.f === "change") {
      const set = t.dataset.f === "types" ? S.types : S.change;
      if (t.checked) set.add(t.value);
      else set.delete(t.value);
      if (t.dataset.f === "types" && S.types.size === 1) {
        const only = [...S.types][0];
        if ((BOUNDARY_LEVELS as string[]).includes(only)) setLevel(only as Level);
      }
      scheduleRefresh(0);
    } else if (t.id === "s-overview") {
      S.overview = t.value === "areas" ? "areas" : "cells";
      syncUrl();
      scheduleHits(0);
    } else if (t.id.startsWith("s-")) {
      const key = t.id.slice(2) as keyof Stack;
      (S.stack as unknown as Record<string, string>)[key] = t.value;
      syncUrl();
      toast("Map reloads");
      location.reload();
    }
  });
  $("#app").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null;
    if (!b || b.closest(".sugg")) return;
    const a = b.dataset.a;
    if (b.dataset.stat) {
      setStat(b.dataset.stat);
    } else if (b.dataset.named) {
      const [l, c] = b.dataset.named.split(":");
      void selectNamed(l, c);
    } else if (a === "ds-open") {
      const v = b.dataset.v!;
      if (S.stat.open.has(v)) S.stat.open.delete(v);
      else S.stat.open.add(v);
      renderLeft();
      void countStats();
    } else if (a === "stat-mode") {
      S.stat.mode = b.dataset.v as Mode;
      S.stat.range = null;
      syncUrl();
      redraw();
    } else if (a === "stat-level") {
      S.stat.level = b.dataset.v as StatLevel;
      S.stat.range = null;
      syncUrl();
      redraw();
    } else if (a === "stat-off") setStat(null);
    else if (a === "stat-range-off") {
      S.stat.range = null;
      syncUrl();
      redraw();
    } else if (a === "stat-pick" && statView) {
      void select({ layer: statView.level, fid: Number(b.dataset.v) });
    } else if (a === "stat-sort") {
      S.stat.sort = b.dataset.v === "lq" ? "lq" : "share";
      renderDetail();
    } else if (a === "pblock-more") {
      const ds = b.dataset.v!;
      if (!expandedBlocks.delete(ds)) expandedBlocks.add(ds);
      renderDetail();
    } else if (a === "pblock-src") {
      void showBlockSource(b.dataset.v!);
    } else if (b.dataset.art) {
      void selectArticle(b.dataset.art);
    } else if (b.dataset.addr) {
      void selectAddress(b.dataset.addr);
    } else if (b.dataset.ref) {
      const ref = parseRef(b.dataset.ref);
      if (ref) void select(ref, true);
    } else if (b.dataset.iri) {
      void selectIri(b.dataset.iri, b.dataset.lv!);
    } else if (b.dataset.l) setLevel(b.dataset.l as Level | "auto");
    else if (b.dataset.t) {
      S.tool = S.tool === b.dataset.t ? null : (b.dataset.t as Tool);
      adapter.setTool(S.tool);
      renderTools();
    } else if (b.dataset.d) {
      S.dl = false;
      if (b.dataset.d === "csv") download("results.csv", ["layer,fid,code,label,iri", ...hits.map((h) => [h.layer, h.fid, h.code, `"${h.label.replace(/"/g, '""')}"`, h.iri].join(","))].join("\n"), "text/csv");
      else window.open(kg.exportRdfUrl(hits.map((h) => h.iri)), "_blank");
      renderLeft();
    } else if (b.id === "zin" || b.id === "zout") {
      const v = adapter.view().bbox, f = b.id === "zin" ? 0.25 : -0.5;
      const dx = (v.xmax - v.xmin) * f, dy = (v.ymax - v.ymin) * f;
      adapter.goTo({ xmin: v.xmin + dx, ymin: v.ymin + dy, xmax: v.xmax - dx, ymax: v.ymax - dy });
    } else if ((a === "adv-add" || a === "adv-group") && advDraft) {
      const g = at(advDraft, b.dataset.p ?? "") as Group;
      g.items.push(a === "adv-add" ? newCond() : { join: g.join === "and" ? "or" : "and", items: [newCond(), newCond()] });
      renderAdvancedPanel();
    } else if (a === "adv-join" && advDraft) {
      const g = at(advDraft, b.dataset.p ?? "") as Group;
      g.join = g.join === "and" ? "or" : "and";
      renderAdvancedPanel();
    } else if (a === "adv-del" && advDraft) {
      const [g, i] = parentOf(advDraft, b.dataset.p ?? "0");
      g.items.splice(i, 1);
      if (!advDraft.items.length) advDraft.items.push(newCond());
      renderAdvancedPanel();
    } else if (a === "adv-clear" && advDraft) {
      advDraft = newAdvanced();
      renderAdvancedPanel();
    } else if (a === "adv-search" && advDraft) {
      S.adv = cqlFor(advDraft, "features") || cqlFor(advDraft, "documents") ? structuredClone(advDraft) : null;
      closeAdvanced();
      renderLeft();
      scheduleRefresh(0);
    } else if (a === "adv-cancel") closeAdvanced();
    else if (a === "adv-edit") openAdvanced();
    else if (a === "adv-off") {
      S.adv = null;
      renderLeft();
      scheduleRefresh(0);
    } else if (a === "unscope") unscope();
    else if (a === "left-hide") $("#app").classList.add("left-off");
    else if (a === "mode-study" || a === "explore" || a === "ltab") {
      S.mode = a === "ltab" ? (b.dataset.v as LeftTab) : a === "explore" ? "explore" : "study";
      // Explore works on the map; the study panel closes and opens again from the breadcrumb.
      if (S.mode === "explore" && study.isOpen) study.close();
      if (S.mode === "explore") hideStart();
      syncUrl();
      renderLeft();
      if (S.mode === "explore") scheduleRefresh(0);
    } else if (a === "studies") {
      if (sources?.isOpen) $("#srcback").click();
      if (S.mode !== "study") { S.mode = "study"; syncUrl(); renderLeft(); }
    } else if (a === "study-show" && study.current) study.open(study.current, false, studyId(study.current, studyStem));
    else if (a === "saved") {
      const sv = studies.find((x) => x.id === b.dataset.v);
      if (sv?.stem) void studyHazard(sv.stem);
      else if (sv?.geometry) { studyStem = null; showStudy({ name: sv.name, geometry: sv.geometry }); }
    } else if (a === "forget") {
      studies = forgetStudy(b.dataset.v!);
      renderLeft();
    } else if (a === "hazard") void studyHazard(b.dataset.v!);
    else if (a === "new-draw") {
      S.tool = "poly";
      adapter.setTool("poly");
      renderTools();
    } else if (a === "new-find") ($("#q") as HTMLInputElement).focus();
    else if (a === "colour") setStat(b.dataset.v || null);
    else if (a === "focus") setFocus(b.dataset.v || null);
    else if (a === "travel") setTravel(b.dataset.v || null);
    else if (a === "travel-unpick" && travel) { travel.picked = null; redraw(); }
    else if (a === "travel-measure") setTravelMeasure(b.dataset.v as TravelMeasure);
    else if (a === "travel-rings" && travel && S.sel?.layer === "sa1") {
      if (travel.ringFrom?.fid === S.sel.fid) travel.ringFrom = null;
      else {
        const bb = detail?.bbox;
        travel.ring(S.sel.fid, b.dataset.v || String(S.sel.fid), bb ? [(bb.xmin + bb.xmax) / 2, (bb.ymin + bb.ymax) / 2] : null);
      }
      renderDetail();
      redraw();
    } else if (a === "travel-unring" && travel) { travel.ringFrom = null; renderDetail(); redraw(); }
    else if (a === "card-open") {
      const k = b.dataset.v as PlaceKind;
      card.open = card.open === k ? null : k;
      card.folded = false;
      if (card.open && !S.places.has(k)) { S.places.add(k); syncUrl(); void drawPlaces(); renderLeft(); }
      void renderCardList();
    } else if (a === "card-fold") { card.folded = !card.folded; renderCard(); }
    else if (a === "card-csv" && card.open) {
      const pts = card.counts.get(card.open) ?? [];
      download(`${card.open}-${(study.current?.name ?? "area").replace(/[^\w-]+/g, "-").toLowerCase()}.csv`,
        csv([["name", "iri", "lon", "lat"], ...pts.map((x) => [card.names.get(x.iri) ?? "", x.iri, x.xy[0], x.xy[1]])]), "text/csv");
    } else if (a === "place-go") {
      const x = [...card.counts.values()].flat().find((pp) => pp.iri === b.dataset.v);
      if (x) adapter.goTo({ xmin: x.xy[0] - 0.01, ymin: x.xy[1] - 0.008, xmax: x.xy[0] + 0.01, ymax: x.xy[1] + 0.008 });
    }
    else if (a === "study" && S.scope.kind === "drawn") { studyStem = null; const inp = fromShape(S.scope.shape); study.open(inp, false, studyId(inp, null)); }
    else if (a === "study-r" && addrDetail?.point) (studyStem = null, showStudy(fromPoint(`${addrDetail.label}, ${b.dataset.v} km`, addrDetail.point, Number(b.dataset.v))));
    else if (a === "start-region") void studyRegion(START.region.iri, START.region.name);
    else if (a === "start-address") void startAddress();
    else if (a === "start-close") hideStart();
    else if (a === "study-region") void studyRegion(b.dataset.region!, b.dataset.v ?? "");
    else if (a === "search-area") scheduleRefresh(0);
    else if (a === "retry") scheduleRefresh(0);
    else if (a === "size") {
      S.size = b.dataset.v === "" || S.size === Number(b.dataset.v) ? null : Number(b.dataset.v);
      scheduleRefresh(0);
    } else if (a === "more") void more();
    else if (a === "dl") {
      S.dl = !S.dl;
      renderLeft();
    } else if (a === "area-open") openHere();
    else if (a === "area-clear") clearDrawn();
    else if (a === "here-close") { wh.open = false; renderDetail(); }
    else if (a === "here-level") { wh.level = b.dataset.v as HereLevel; renderDetail(); void loadHere(); }
    else if (a === "here-retry") { wh.key = ""; void loadHere(); }
    else if (a === "area-zoom" && drawnShape()) adapter.goTo(drawnShape()!.bbox);
    else if (a === "apportion") void runApportion();
    else if (a === "close") closeDetail();
    else if (a === "here") void hereSelect(b.dataset.v!);
    else if (a === "inside" && S.sel) void scopeToArea(S.sel);
    else if (a === "zoomto" && S.named && namedHit?.detail?.bbox) adapter.goTo(namedHit.detail.bbox);
    else if (a === "zoomto" && detail?.bbox) adapter.goTo(detail.bbox);
    else if (a === "kids" && S.sel) {
      S.types = new Set([b.dataset.v!]);
      S.q = ($("#q") as HTMLInputElement).value = "";
      if ((BOUNDARY_LEVELS as string[]).includes(b.dataset.v!)) setLevel(b.dataset.v as Level, false);
      void scopeToArea(S.sel);
    } else if (a === "copy" && S.addr) {
      void navigator.clipboard?.writeText(S.addr).then(() => toast("IRI copied"), () => toast(S.addr!));
    } else if (a === "zoomto" && S.addr && addrDetail?.point) {
      adapter.goTo(pointBox(addrDetail.point));
    } else if (a === "copy" && S.art) {
      void navigator.clipboard?.writeText(S.art).then(() => toast("IRI copied"), () => toast(S.art!));
    } else if (a === "copy" && S.named && namedHit) {
      void navigator.clipboard?.writeText(namedHit.iri).then(() => toast("IRI copied"), () => toast(namedHit!.iri));
    } else if (a === "copy" && detail) {
      void navigator.clipboard?.writeText(detail.iri).then(() => toast("IRI copied"), () => toast(detail!.iri));
    } else if (a === "copyrun") {
      const text = JSON.stringify({ stack: S.stack, url: location.href, metrics: app.metrics, kg: kg.calls.slice(-50) }, null, 1);
      void navigator.clipboard?.writeText(text).then(() => toast("Timings copied"), () => download("timings.json", text, "application/json"));
    }
  });
  // The histogram legend: a drag selects a range of the drawn value; a click clears it.
  let drag: { x0: number; svg: SVGSVGElement } | null = null;
  const pos = (svg: SVGSVGElement, e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  $("#legend").addEventListener("pointerdown", (e) => {
    const svg = (e.target as Element).closest("svg.histo") as SVGSVGElement | null;
    if (!svg) return;
    drag = { x0: pos(svg, e), svg };
    svg.setPointerCapture(e.pointerId);
  });
  $("#legend").addEventListener("pointermove", (e) => {
    if (!drag) return;
    const a = Math.min(drag.x0, pos(drag.svg, e)), b = Math.max(drag.x0, pos(drag.svg, e));
    let r = drag.svg.querySelector("rect.sel");
    if (!r) {
      r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r.setAttribute("class", "sel");
      r.setAttribute("y", "0");
      r.setAttribute("height", "64");
      drag.svg.appendChild(r);
    }
    r.setAttribute("x", String(a * HIST_W));
    r.setAttribute("width", String(Math.max(1, (b - a) * HIST_W)));
  });
  $("#legend").addEventListener("pointerup", (e) => {
    if (!drag || !statView) return (drag = null);
    const p1 = pos(drag.svg, e), p0 = drag.x0, svg = drag.svg;
    drag = null;
    if (Math.abs(p1 - p0) * HIST_W < 3) S.stat.range = null;
    else {
      const lo = Number(svg.dataset.lo), hi = Number(svg.dataset.hi);
      const at = (q: number) => (svg.dataset.log === "1" ? Math.exp(Math.log(lo) + q * (Math.log(hi) - Math.log(lo))) : lo + q * (hi - lo));
      S.stat.range = [at(Math.min(p0, p1)), at(Math.max(p0, p1))];
    }
    syncUrl();
    void refreshStats();
  });
  void BINS;
  $("#detail").addEventListener("toggle", (e) => {
    if ((e.target as HTMLElement).id !== "fprov") return;
    S.prov = (e.target as HTMLDetailsElement).open;
    const body = $("#provbody");
    if (S.prov && !body.innerHTML && S.sel) {
      body.innerHTML = `<p class="crumbs" style="margin:8px 0 0">Loading</p>`;
      const ref = S.sel;
      void kg.feature(ref.layer, ref.fid, true).then((d) => {
        if (S.sel !== ref || !d) return;
        detail = Object.assign(detail ?? d, { provenance: d.provenance });
        $("#provbody").innerHTML = provHtml(d);
      });
    }
  }, true);
}

function setLevel(l: Level | "auto", hitsToo = true) {
  S.level = l;
  shadedLevel = null;
  adapter.setBoundaries(l);
  renderLevels();
  syncUrl();
  if (hitsToo) scheduleHits(0);
}

async function selectIri(iri: string, level: string) {
  const r = await kg.search({ text: iri.replace(/^.*\//, ""), layers: [level], changeLabel: [], area: null, ancestor: [], bbox: null }, 5);
  const h = r.hits.find((x) => x.iri === iri) ?? r.hits[0];
  if (h) void select({ layer: h.layer, fid: h.fid }, true);
}

void main().catch((e) => {
  app.errors.push(String((e as Error).message || e));
  $("#left").innerHTML = `<div class="err">${esc((e as Error).message)}</div>`;
});
