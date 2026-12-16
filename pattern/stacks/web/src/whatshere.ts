// What's here for a drawn area (decisions drawn-area-whats-here-async-share and
// drawn-area-apportion-on-demand): the share of a region's area inside the drawn shape, computed in the
// browser from the region's WKT, and the area's Census counts apportioned by Mesh Block persons through
// the stored queries area-weights and area-counts, as the study's steps run them.
import type { Shape } from "./adapter.ts";
import { ASSIST_ALL, DS, executeKg, iri, lit, shapeRing, table, weightsArgs, type StudyInput } from "./study.ts";
import { bySa2, parseShares, type Poly } from "./overlap.ts";

export { areaShare, insideTag, polysOf, type Poly } from "./overlap.ts";

export const shapePolys = (s: Shape): Poly[] => [[shapeRing(s)]];

export interface Figure { label: string; est: number; low: number; high: number }
export interface Apportioned { figures: Figure[]; regions: { sa2: string; persons: number; inside: number }[]; sa1s: number; ms: number }

/** The datasets the apportioned figures come from: persons, need for assistance, English not well. */
const DATASETS = [DS + "census2021-persons", DS + "census2021-assistance", DS + "census2021-language-english"];

/** Census counts apportioned to a drawn area: area-weights for its Ed3 SA1 shares, then area-counts on them. */
export async function apportion(api: string, input: StudyInput): Promise<Apportioned> {
  const t0 = performance.now();
  const w = await executeKg(api, "area-weights", weightsArgs(input.geometry, input.name), "application/n-triples");
  if (!w.res.ok) throw new Error(`area-weights: ${w.res.status} ${w.text.slice(0, 160)}`);
  const rows = parseShares(w.text);
  if (!rows.length) return { figures: [], regions: [], sa1s: 0, ms: performance.now() - t0 };
  const shares = table(["sa1", "share", "shareLow", "shareHigh"],
    rows.map((r) => [iri(r.sa1), lit(r.share, "decimal"), lit(r.low, "decimal"), lit(r.high, "decimal")]));
  const c = await executeKg(api, "area-counts", [shares, table(["dataset"], DATASETS.map((d) => [iri(d)]))], "application/sparql-results+json");
  if (!c.res.ok) throw new Error(`area-counts: ${c.res.status} ${c.text.slice(0, 160)}`);
  const out = (JSON.parse(c.text) as { results: { bindings: Record<string, { value: string }>[] } }).results.bindings
    .map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])) as Record<string, string>);
  const fig = (label: string, r: Record<string, string> | undefined): Figure[] =>
    r ? [{ label, est: Number(r.estimate), low: Number(r.low ?? r.estimate), high: Number(r.high ?? r.estimate) }] : [];
  // The same rows the study's figures read: the persons row, the "all" assistance item, the English table total.
  const figures = [
    ...fig("Persons", out.find((r) => r.dataset === DATASETS[0])),
    ...fig("Need assistance", out.find((r) => r.dataset === DATASETS[1] && r.item?.replace(/^.*\//, "") === ASSIST_ALL.replace(/^.*\//, ""))),
    ...fig("English not well", out.find((r) => r.dataset === DATASETS[2] && r.total === "true")),
  ];
  return { figures, regions: bySa2(rows), sa1s: rows.length, ms: performance.now() - t0 };
}
