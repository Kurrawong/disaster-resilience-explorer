// Sitreps of a study area (packages dr-sitrep-graph-rules, dr-centre-profile and dr-isolated-sa1s;
// decisions dr-sitrep-named-graphs, dr-sitrep-derivation-graph, dr-centre-catchment-nearest and
// dr-isolation-from-mesh-block-travel-files). Each sitrep is a named graph of observed facts in the
// page's Oxigraph store, written with the stored updates situation-*.ru of library asgs-study. derive()
// clears <sitrep>/inferred and fills it again: the centres' catchments and estimated profiles, the
// SA1s the sitrep's road closures cut off and their needs, and what rule set situation infers.
//
// The module has no DOM and no map: the page (study.ts) supplies an Env. test/situation.test.ts tests
// its helpers on Node.

export type Term = { type: "uri" | "literal" | "bnode"; value: string; datatype?: string; "xml:lang"?: string };
type Binding = Record<string, Term>;
export type Results = { head: { vars: string[] }; results: { bindings: Binding[] } };
export type Row = Record<string, string>;
export interface Lib {
  query(name: string): { select(p: { arguments?: unknown[] }): Promise<Results> };
  update(name: string): { run(p: { arguments?: unknown[] }): Promise<void> };
}
export interface OxStore {
  load(input: string, o: { format: string; to_graph_name?: unknown }): void;
  dump(o: { format: string; from_graph_name?: unknown }): string;
}

/** What derive() needs from the page. */
export interface Env {
  lib: Lib;
  store: OxStore;
  namedNode: (iri: string) => unknown;
  /** Run a stored query of library asgs-pattern on the KG: its result and the query version that ran. */
  kg(tool: string, args: unknown[], step?: string): Promise<{ results: Results; version: string }>;
  /** Run a rule set of library asgs-study on N-Triples: its final graph and the rule set version. */
  rules(name: string, facts: string): Promise<{ graph: string; version: string }>;
  /** The Mesh Block fids with neither a hospital nor a road out within the cap in a travel scenario of
   *  the study, and the files read; null when the study has no travel files. */
  cutOff(stem: string, scenario: string): Promise<{ fids: number[]; sources: string[] } | null>;
}

export const SIT = "https://example.org/asgs/situation/def#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const GEO_WKT = "http://www.opengis.net/ont/geosparql#wktLiteral";
const DS = "https://example.org/asgs/stat/dataset/";
const IRSD = "https://example.org/asgs/class/seifa/IRSD";
export const TRAVEL = "https://example.org/asgs/travel/";

export const iri = (value: string): Term => ({ type: "uri", value });
export const lit = (value: string | number, type?: string): Term => ({ type: "literal", value: String(value), ...(type ? { datatype: type.includes("#") ? type : XSD + type } : {}) });
export const table = (vars: string[], rows: (Term | undefined)[][]) => ({
  head: { vars },
  results: { bindings: rows.map((r) => Object.fromEntries(vars.map((v, i) => [v, r[i]]).filter(([, t]) => t))) },
});
export const plain = (r: Binding): Row => Object.fromEntries(Object.entries(r).map(([k, t]) => [k, t.value]));
const tail = (s: string) => s.replace(/^.*[/#]/, "");

/** The age bands of area-age-bands as measure IRIs. */
const BAND: Record<string, string> = { "65+": SIT + "aged65", "75+": SIT + "aged75", "85+": SIT + "aged85" };

/** The queries a profile runs on a set of SA1 shares, with their arguments beyond the shares. */
export const PROFILE: { tool: string; title: string; args: unknown[] }[] = [
  { tool: "area-counts", title: "Persons, need for assistance, English not well", args: [table(["dataset"], [[iri(DS + "census2021-persons")], [iri(DS + "census2021-assistance")], [iri(DS + "census2021-language-english")]])] },
  { tool: "area-age-bands", title: "Older people", args: [] },
  { tool: "area-seifa-deciles", title: "Persons by IRSD decile", args: [table(["index"], [[iri(IRSD)]])] },
  { tool: "area-health-conditions", title: "Long-term health conditions", args: [] },
];
/** The resupply needs of the isolated SA1s: persons, 75+, assistance and health conditions. */
const NEEDS = [
  { tool: "area-counts", title: "Persons and need for assistance", args: [table(["dataset"], [[iri(DS + "census2021-persons")], [iri(DS + "census2021-assistance")]])] },
  { tool: "area-age-bands", title: "Older people", args: [] },
  { tool: "area-health-conditions", title: "Long-term health conditions", args: [] },
];

/** A result row's measure: its item, else its age band or SEIFA index, else its dataset (a total). */
export function measureOf(r: Row): string {
  return r.item ?? (r.band ? BAND[r.band] : undefined) ?? r.index ?? r.dataset;
}

/** POINT(lon lat), or the latitude-first point geof:centroid gives in EPSG:7844, as [lon, lat]. */
export function lonLat(wkt: string): [number, number] | null {
  const latFirst = /EPSG\/0\/(7844|4283|4326)>/.test(wkt);
  const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(wkt);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return latFirst ? [b, a] : [a, b];
}

/** Distance in km between two lon/lat points (haversine). */
export function km(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const dφ = (b[1] - a[1]) * r, dλ = (b[0] - a[0]) * r;
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dλ / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
}

/** Each point's nearest centre, by index; ties go to the lower index. */
export function nearest(points: [number, number][], centres: [number, number][]): number[] {
  return points.map((p) => {
    let best = -1, d = Infinity;
    centres.forEach((c, i) => { const x = km(p, c); if (x < d) { d = x; best = i; } });
    return best;
  });
}

/** The sitrep IRI for a time: <area>/sitrep/<UTC yyyymmddThhmmZ>. */
export const sitrepIri = (area: string, at: string) => `${area}/sitrep/${new Date(at).toISOString().replace(/[-:]/g, "").slice(0, 13)}Z`;
/** A centre's IRI from its name, under the study area. */
export const centreIri = (area: string, name: string) => `${area}/centre/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "centre"}`;
/** A scenario's IRI and back. */
export const scenarioIri = (stem: string, id: string) => `${TRAVEL}${stem}/scenario/${id}`;
export function scenarioOf(iri: string): { stem: string; id: string } | null {
  const m = new RegExp(`^${TRAVEL.replace(/[.]/g, "\\.")}([^/]+)/scenario/([^/]+)$`).exec(iri);
  return m ? { stem: m[1], id: m[2] } : null;
}

export interface DeriveReport { ms: number; centres: number; sa1s: number; unplaced: number; cutOff: number; steps: { title: string; ms: number }[] }

export class Situation {
  env: Env;
  area: string;
  /** Ed3 SA1 to its centroid, from area-sa1-centroids, once per area. */
  private centroids: Promise<{ at: Map<string, [number, number]>; version: string }> | null = null;

  constructor(env: Env, area: string) {
    this.env = env;
    this.area = area;
  }

  private async rows(name: string, vars: string[], values: Term[]): Promise<Row[]> {
    const r = await this.env.lib.query(name).select({ arguments: [table(vars, [values])] });
    return r.results.bindings.map(plain);
  }

  sitreps(): Promise<Row[]> { return this.rows("situation-sitreps", ["area"], [iri(this.area)]); }

  /** Load sitreps from a TriG file, such as the demo's, unless the area has sitreps already. */
  async loadTrig(trig: string): Promise<boolean> {
    if ((await this.sitreps()).length) return false;
    this.env.store.load(trig, { format: "application/trig" });
    return true;
  }

  /** Write a sitrep at a time, naming a travel scenario or none; it takes the centres of the latest
   *  earlier sitrep, without their headcounts. Returns its IRI. */
  async writeSitrep(at: string, scenario?: string, note?: string): Promise<string> {
    const sitrep = sitrepIri(this.area, at);
    const t = Date.parse(at);
    const earlier = (await this.sitreps()).filter((s) => Date.parse(s.at) < t).at(-1);
    await this.env.lib.update("situation-write-sitrep").run({
      arguments: [table(["area", "sitrep", "at", "scenario", "note", "from"],
        [[iri(this.area), iri(sitrep), lit(new Date(at).toISOString(), "dateTime"), scenario ? iri(scenario) : undefined, note ? lit(note) : undefined, earlier ? iri(earlier.sitrep) : undefined]])],
    });
    return sitrep;
  }

  async addCentre(sitrep: string, c: { name: string; at: [number, number]; capacity?: number; headcount?: number }): Promise<string> {
    const centre = centreIri(this.area, c.name);
    await this.env.lib.update("situation-add-centre").run({
      arguments: [table(["sitrep", "centre", "name", "wkt", "capacity", "headcount"],
        [[iri(sitrep), iri(centre), lit(c.name), lit(`POINT(${c.at[0].toFixed(6)} ${c.at[1].toFixed(6)})`, GEO_WKT),
          c.capacity != null ? lit(c.capacity, "integer") : undefined, c.headcount != null ? lit(c.headcount, "integer") : undefined]])],
    });
    return centre;
  }

  async setHeadcount(sitrep: string, centre: string, headcount: number) {
    await this.env.lib.update("situation-set-headcount").run({
      arguments: [table(["sitrep", "centre", "headcount"], [[iri(sitrep), iri(centre), lit(headcount, "integer")]])],
    });
  }

  private centroidsOf(sa1s: string[]) {
    this.centroids ??= this.env.kg("area-sa1-centroids", [table(["sa1"], sa1s.map((s) => [iri(s)]))], `${this.area}/centroids`).then(({ results, version }) => ({
      version,
      at: new Map(results.results.bindings.map(plain).flatMap((r) => { const p = lonLat(r.centroid ?? ""); return p ? [[r.sa1, p] as [string, [number, number]]] : []; })),
    }));
    this.centroids.catch(() => { this.centroids = null; });
    return this.centroids;
  }

  /** Clear <sitrep>/inferred and derive it again: catchments and profiles, cut-off SA1s and their
   *  needs, then rule set situation over the sitrep and those estimates. */
  async derive(sitrep: string): Promise<DeriveReport> {
    const { lib, store, namedNode } = this.env;
    const t0 = performance.now();
    const report: DeriveReport = { ms: 0, centres: 0, sa1s: 0, unplaced: 0, cutOff: 0, steps: [] };
    const derived = `${sitrep}/inferred`;
    const S = [table(["sitrep"], [[iri(sitrep)]])];
    await lib.update("situation-clear-derived").run({ arguments: S });
    const info = (await this.sitreps()).find((s) => s.sitrep === sitrep);
    if (!info) throw new Error(`sitrep ${sitrep}: not in the store`);
    let order = 0;
    const step = async (key: string, title: string, plan: string, started: string, t: number) => {
      const s = `${sitrep}/step/${key}`;
      await lib.update("situation-record-step").run({
        arguments: [table(["sitrep", "area", "step", "title", "order", "plan", "started", "ended"],
          [[iri(sitrep), iri(this.area), iri(s), lit(title), lit(order++, "integer"), iri(plan), lit(started, "dateTime"), lit(new Date().toISOString(), "dateTime")]])],
      });
      report.steps.push({ title, ms: performance.now() - t });
      return s;
    };
    const estimates = async (stepIri: string, about: string, rows: Row[], scale: number, n0: number) => {
      if (!rows.length) return n0;
      const vars = ["estimate", "about", "measure", "decile", "value", "low", "high"];
      const num = (x: string | undefined) => (x == null ? undefined : lit(Number(x) * scale, "decimal"));
      await lib.update("situation-record-estimates").run({
        arguments: [table(["sitrep"], [[iri(sitrep)]]), table(["step"], [[iri(stepIri)]]),
          table(vars, rows.map((r, i) => [iri(`${sitrep}/estimate/${tail(about)}/${n0 + i}`), iri(about), iri(measureOf(r)),
            r.decile ? lit(r.decile, "integer") : undefined, num(r.estimate), num(r.low ?? r.estimate), num(r.high ?? r.estimate)]))],
      });
      return n0 + rows.length;
    };
    const run = async (tool: string, shares: ReturnType<typeof table>, args: unknown[], key: string) => {
      const { results, version } = await this.env.kg(tool, [shares, ...args], `${sitrep}/step/${key}`);
      return { rows: results.results.bindings.map(plain), version };
    };

    // The SA1s the sitrep's scenario cuts off, as NoRoute facts in the derived graph.
    const sc = info.scenario ? scenarioOf(info.scenario) : null;
    if (sc) {
      const cut = await this.env.cutOff(sc.stem, sc.id);
      if (cut?.fids.length) {
        const { results, version } = await this.env.kg("mesh-block-persons", [table(["fid"], cut.fids.map((f) => [lit(f, "integer")]))], `${sitrep}/noroute`);
        const by = new Map<string, { mbs: number; persons: number; of: number }>();
        for (const r of results.results.bindings.map(plain)) {
          const x = by.get(r.sa1) ?? { mbs: 0, persons: 0, of: Number(r.sa1Persons ?? 0) };
          x.mbs++;
          x.persons += Number(r.persons ?? 0);
          by.set(r.sa1, x);
        }
        report.cutOff = cut.fids.length;
        await lib.update("situation-record-no-route").run({
          arguments: [table(["sitrep"], [[iri(sitrep)]]), table(["source"], [...cut.sources, version].map((s) => [iri(s)])),
            table(["fact", "sa1", "meshBlocks", "persons", "share"], [...by].map(([sa1, x]) => [iri(`${sitrep}/noroute/${tail(sa1)}`), iri(sa1),
              lit(x.mbs, "integer"), lit(Math.round(x.persons * 100) / 100, "decimal"), lit(x.of > 0 ? Math.min(1, x.persons / x.of) : 0, "decimal")]))],
        });
      }
      // Their needs: the area queries on the cut-off persons' shares, unscaled.
      const shares = await lib.query("situation-no-route-shares").select({ arguments: S });
      if (shares.results.bindings.length) {
        let n = 0;
        for (const q of NEEDS) {
          const t1 = performance.now(), st = new Date().toISOString();
          const { rows, version } = await run(q.tool, shares, q.args, `isolated-${q.tool}`);
          const s = await step(`isolated-${q.tool}`, `Isolated SA1s: ${q.title}`, version, st, t1);
          n = await estimates(s, `${sitrep}/isolated`, rows, 1, n);
        }
      }
    }

    // Catchments: each study SA1 goes to the centre nearest its centroid; then each centre's profile
    // from its catchment's shares, scaled to its headcount.
    const centres = (await this.rows("situation-centres", ["sitrep"], [iri(sitrep)])).map((c) => ({ ...c, at: lonLat(c.wkt) }));
    const placed = centres.filter((c) => c.at) as (Row & { at: [number, number] })[];
    report.centres = placed.length;
    if (placed.length) {
      const t = performance.now(), started = new Date().toISOString();
      const shares = (await lib.query("study-area-shares").select({ arguments: [table(["area"], [[iri(this.area)]])] })).results.bindings;
      const { at, version } = await this.centroidsOf(shares.map((b) => b.sa1.value));
      const located = shares.filter((b) => at.has(b.sa1.value));
      report.sa1s = located.length;
      report.unplaced = shares.length - located.length;
      const near = nearest(located.map((b) => at.get(b.sa1.value)!), placed.map((c) => c.at));
      await step("catchments", "Catchments: study SA1s nearest each centre", version, started, t);
      const catchRows: (Term | undefined)[][] = [];
      for (const [i, c] of placed.entries()) {
        const members = located.filter((_, k) => near[k] === i);
        if (!members.length) continue;
        const shareArg = table(["sa1", "share", "shareLow", "shareHigh"], members.map((b) => [b.sa1, b.share, b.shareLow, b.shareHigh]));
        const results: { rows: Row[]; version: string; title: string; tool: string; t: number; started: string }[] = [];
        for (const q of PROFILE) {
          const t1 = performance.now(), st = new Date().toISOString();
          results.push({ ...(await run(q.tool, shareArg, q.args, `${tail(c.centre)}-${q.tool}`)), title: q.title, tool: q.tool, t: t1, started: st });
        }
        const persons = Number(results[0].rows.find((r) => r.dataset === DS + "census2021-persons" && r.total !== "true")?.estimate ?? 0);
        const head = c.headcount != null ? Number(c.headcount) : null;
        const scale = head != null && persons > 0 ? head / persons : null;
        for (const m of members) catchRows.push([iri(c.centre), m.sa1, lit(Math.round(persons * 100) / 100, "decimal"), scale != null ? lit(scale, "decimal") : undefined]);
        if (scale == null) continue;
        let n = 0;
        for (const r of results) {
          const s = await step(`${tail(c.centre)}-${r.tool}`, `${c.name}: ${r.title}`, r.version, r.started, r.t);
          n = await estimates(s, c.centre, r.rows, scale, n);
        }
      }
      if (catchRows.length) {
        await lib.update("situation-record-catchments").run({
          arguments: [table(["sitrep"], [[iri(sitrep)]]), table(["centre", "sa1", "persons", "scale"], catchRows)],
        });
      }
    }

    // Rule set situation over the sitrep and what was derived so far; its inferences join the
    // derived graph, with the rules step recorded in it.
    const t = performance.now(), started = new Date().toISOString();
    const facts = store.dump({ format: "application/n-triples", from_graph_name: namedNode(sitrep) })
      + store.dump({ format: "application/n-triples", from_graph_name: namedNode(derived) });
    const { graph, version } = await this.env.rules("situation", facts);
    store.load(graph, { format: "application/n-triples", to_graph_name: namedNode(derived) });
    await step("rules", "Rule set situation", version, started, t);
    report.ms = performance.now() - t0;
    return report;
  }

  /** What the panel shows for a sitrep, read back from its graphs. */
  async view(sitrep: string) {
    const [centres, figures, isolated, catchments, steps] = await Promise.all(
      ["situation-centres", "situation-figures", "situation-isolated", "situation-catchments", "situation-steps"].map((q) => this.rows(q, ["sitrep"], [iri(sitrep)])));
    return { centres, figures, isolated, catchments, steps };
  }
}
