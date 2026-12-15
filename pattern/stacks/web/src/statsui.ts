// The statistics parts of the Area Brief screen, as HTML: the Statistics group of the Results
// facet, the bar over the map, the histogram legend and the region panel's Statistics section.
// main.ts owns the state and the events; these functions only render.
import { MODE_LABEL, TOO_FEW, classOf, type Catalogue, type Classes, type Mode, type Series, type StatLevel } from "./stats.ts";

const fmt = (n: number) => n.toLocaleString("en-AU");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const LEVEL_NAME: Record<string, [string, string]> = {
  sa1: ["SA1", "SA1s"], sa2: ["SA2", "SA2s"], sa3: ["SA3", "SA3s"], sa4: ["SA4", "SA4s"], ste: ["State", "states"], lga: ["Council", "councils"], mb: ["Mesh Block", "Mesh Blocks"],
};
const QUALITY = ["", "Good", "Acceptable", "Poor"];

/** A dataset title without the publisher's catalogue detail in parentheses. */
export function shortTitle(t: string): string {
  return t.replace(/\s*\([^)]*\)/g, "").replace(/, persons$|, total responses$/, "");
}

/** Number as the map and panel show it, for a mode. */
export function fmtValue(x: number | null, mode: Mode, s?: Series): string {
  if (x == null) return "no data";
  if (Number.isNaN(x)) return "too few";
  if (mode === "share") return `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
  if (mode === "lq") return `${x.toFixed(x < 10 ? 2 : 0)}×`;
  if (mode === "density" || mode === "dots") return `${x < 10 ? x.toFixed(1) : fmt(Math.round(x))} /km²`;
  if (s?.measure.kind === "count") return fmt(Math.round(x));
  return x % 1 ? x.toFixed(1) : fmt(x);
}

// ------------------------------------------------------------------ Results facet, Statistics group

export interface StatRow { s: Series; count?: { n: number; level: StatLevel } }

export function statsGroup(cat: Catalogue, rows: Map<string, StatRow[]>, open: Set<string>, on: string | null, text: boolean): string {
  let h = "";
  for (const [ds, list] of rows) {
    const d = cat.datasets.get(ds);
    if (!d) continue;
    const isOpen = text || open.has(ds) || list.some((r) => r.s.id === on);
    h += `<button class="frow dsrow" data-a="ds-open" data-v="${esc(ds)}" aria-expanded="${isOpen}" title="${esc(d.title)}"><span class="caret">${isOpen ? "▾" : "▸"}</span><span>${esc(shortTitle(d.title))}</span><span class="n num">${list.length}</span></button>`;
    if (!isOpen) continue;
    for (const r of list) {
      const c = r.count;
      h += `<button class="frow srow${r.s.id === on ? " on" : ""}${c && !c.n ? " zero" : ""}" data-stat="${esc(r.s.id)}" title="${esc(r.s.measure.label)}"><span></span><span class="nm">${esc(cat.title(r.s))}</span><span class="n num">${c ? `${fmt(c.n)} ${LEVEL_NAME[c.level][1]}` : ""}</span></button>`;
    }
  }
  return h;
}

// ------------------------------------------------------------------ bar over the map

export interface BarState { mode: Mode; level: StatLevel; smooth: boolean; m: number; range: [number, number] | null }

export function statsBar(cat: Catalogue, s: Series, st: BarState, modes: Mode[], levels: StatLevel[], allowed: Set<StatLevel>): string {
  const measures = cat.measuresOf(s);
  const seg = (a: string, items: [string, string, boolean, string?][]) =>
    `<div class="seg">${items.map(([v, l, on, t]) => `<button data-a="${a}" data-v="${v}" aria-pressed="${on}"${t ? ` title="${esc(t)}"` : ""}>${esc(l)}</button>`).join("")}</div>`;
  let h = `<div class="sline"><b class="stitle" title="${esc(s.dataset.title)}">${esc(cat.title(s))}</b><span class="sds">${esc(shortTitle(s.dataset.title))}</span><button class="x" data-a="stat-off" aria-label="Stop the map" title="Stop the map">×</button></div><div class="sline">`;
  if (measures.length > 1) h += `<select data-a="stat-measure" aria-label="Measure">${measures.map((m) => `<option value="${esc(m.id)}" ${m.id === s.id ? "selected" : ""}>${esc(m.measure.label)}</option>`).join("")}</select>`;
  if (modes.length > 1) h += seg("stat-mode", modes.map((m) => [m, MODE_LABEL[m], m === st.mode, m === "dots" ? "Dots spread over Mesh Blocks with usual residents" : m === "density" ? "Per km² of Mesh Blocks with usual residents" : m === "lq" ? "Share here over share in Australia" : undefined]));
  h += seg("stat-level", levels.map((l) => [l, LEVEL_NAME[l][0], l === st.level, allowed.has(l) ? undefined : "Not published at this level"]))
    .replace(/<button data-a="stat-level" data-v="(\w+)"([^>]*)title="Not published at this level"/g, '<button data-a="stat-level" data-v="$1"$2title="Not published at this level" disabled');
  if (st.level === "sa1" && (st.mode === "share" || st.mode === "lq"))
    h += `<label class="tgl" title="Shrink each SA1 share toward its SA2 share by its table total (empirical Bayes)${st.smooth ? `, prior strength ${st.m.toFixed(0)}` : ""}"><input type="checkbox" data-a="stat-smooth" ${st.smooth ? "checked" : ""}> Smooth</label>`;
  if (st.range) h += `<span class="chip">${esc(fmtValue(st.range[0], st.mode, s))} – ${esc(fmtValue(st.range[1], st.mode, s))}<button data-a="stat-range-off" aria-label="Clear range" title="Clear range">×</button></span>`;
  return h + "</div>";
}

// ------------------------------------------------------------------ histogram legend

export interface HistInput {
  s: Series; mode: Mode; level: StatLevel; classes: Classes;
  /** Drawn value per region in view (finite only). */
  values: { fid: number; x: number }[];
  tooFew: number; noData: number; total: number | null;
  range: [number, number] | null; marker: number | null;
  top: { fid: number; x: number; label: string }[]; bottom: { fid: number; x: number; label: string }[];
  dots?: { per: number } | null; hatched: number;
}

export const HIST_W = 280, HIST_H = 64, BINS = 28;

/** The histogram's value axis: linear, or log for densities and vs Australia. */
export function axis(values: number[], log: boolean): { lo: number; hi: number; to: (x: number) => number; from: (p: number) => number } {
  const v = values.filter((x) => Number.isFinite(x) && (!log || x > 0)).sort((a, b) => a - b);
  let lo = v[Math.floor(v.length * 0.01)] ?? 0, hi = v[Math.ceil(v.length * 0.99) - 1] ?? 1;
  if (!log) lo = Math.min(0, lo);
  if (hi <= lo) hi = lo + (log ? lo || 1 : 1);
  const f = log ? Math.log : (x: number) => x, g = log ? Math.exp : (x: number) => x;
  const a = f(lo), b = f(hi);
  return { lo, hi, to: (x) => Math.max(0, Math.min(1, (f(Math.max(x, log ? lo : -Infinity)) - a) / (b - a))), from: (p) => g(a + p * (b - a)) };
}

export function histogram(h: HistInput): string {
  // A decile has ten bars, one per decile, labelled 1 to 10; other measures bin a continuous axis.
  const decile = h.s.measure.kind === "decile";
  const n = decile ? 10 : BINS;
  const ax = decile
    ? { lo: 0.5, hi: 10.5, to: (x: number) => Math.max(0, Math.min(1, (x - 0.5) / 10)), from: (q: number) => 0.5 + q * 10 }
    : axis(h.values.map((v) => v.x), h.classes.log);
  const bins = new Array(n).fill(0);
  for (const v of h.values) bins[Math.min(n - 1, Math.floor(ax.to(v.x) * n))]++;
  const max = Math.max(1, ...bins);
  const bw = HIST_W / n;
  const labelH = decile ? 14 : 14;
  let svg = `<svg class="histo" viewBox="0 0 ${HIST_W} ${HIST_H + labelH}" width="${HIST_W}" height="${HIST_H + labelH}" data-lo="${ax.lo}" data-hi="${ax.hi}" data-log="${h.classes.log && !decile ? 1 : 0}">`;
  for (let i = 0; i < n; i++) {
    const mid = ax.from((i + 0.5) / n);
    const k = classOf(h.classes, mid);
    const bh = bins[i] ? Math.max(2, (bins[i] / max) * HIST_H) : 0;
    const inRange = !h.range || (mid >= h.range[0] && mid <= h.range[1]);
    const tip = decile ? `Decile ${i + 1}: ${fmt(bins[i])}` : `${fmtValue(ax.from(i / n), h.mode, h.s)} – ${fmtValue(ax.from((i + 1) / n), h.mode, h.s)}: ${fmt(bins[i])}`;
    svg += `<rect x="${(i * bw + 0.5).toFixed(1)}" y="${(HIST_H - bh).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${h.classes.colors[k]}" opacity="${inRange ? 1 : 0.3}"><title>${esc(tip)}</title></rect>`;
    if (decile) svg += `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${HIST_H + 12}" text-anchor="middle">${i + 1}</text>`;
  }
  if (h.range) {
    const a = ax.to(h.range[0]) * HIST_W, b = ax.to(h.range[1]) * HIST_W;
    svg += `<rect class="sel" x="${a.toFixed(1)}" y="0" width="${Math.max(1, b - a).toFixed(1)}" height="${HIST_H}"/>`;
  }
  if (h.marker != null && Number.isFinite(h.marker)) {
    const x = ax.to(h.marker) * HIST_W;
    svg += `<line class="mk" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="0" y2="${HIST_H}"/>`;
  }
  if (!decile) svg += `<text x="0" y="${HIST_H + 12}">${esc(fmtValue(ax.lo, h.mode, h.s))}</text><text x="${HIST_W}" y="${HIST_H + 12}" text-anchor="end">${esc(fmtValue(ax.hi, h.mode, h.s))}</text>`;
  svg += `</svg>`;
  const unit = h.s.measure.unit || "";
  const head = `${fmt(h.values.length + h.tooFew + h.noData)} ${LEVEL_NAME[h.level][1]}${h.total != null ? `, ${fmt(Math.round(h.total))} ${esc(unit)}` : ""}`;
  const sw = (c: string, t: string, cls = "") => `<span class="sw${cls}" title="${esc(t)}"><i style="background:${c}"></i>${esc(t)}</span>`;
  const keys = [h.noData ? `<span class="sw nodata" title="Not published for these regions"><i></i>No data (${fmt(h.noData)})</span>` : "", h.tooFew ? sw(TOO_FEW, `Too few (${fmt(h.tooFew)})`) : "", h.hatched ? `<span class="sw hatch" title="Estimate from Ed3 regions with Acceptable or Poor quality"><i></i>Estimate</span>` : "",
    h.dots ? `<span class="sw dot"><i></i>1 dot = ${fmt(h.dots.per)} ${esc(unit)}</span>` : ""].filter(Boolean).join("");
  const list = (rows: HistInput["top"]) => rows.map((r) => `<button data-a="stat-pick" data-v="${r.fid}" title="${esc(r.label)}"><span class="nm">${esc(r.label)}</span><span class="num">${esc(fmtValue(r.x, h.mode, h.s))}</span></button>`).join("");
  return `<div class="hhead num">${head}</div>${svg}${keys ? `<div class="keys">${keys}</div>` : ""}${h.top.length ? `<div class="tb"><div><h3>Top</h3>${list(h.top)}</div><div><h3>Bottom</h3>${list(h.bottom)}</div></div>` : ""}`;
}

// ------------------------------------------------------------------ region panel

export interface ProfileRow { obs?: string; dataset: string; item: string; measure: string; period: string; value: number; source: string; ratio: number }
interface Est { value: number; est: boolean; sources: [string, number][] }
/** Where a block's figures were read: the KG's region-statistics rows (with their observation IRIs
 *  where the server returns them), or a display file summed from the level below. */
export type BlockSource = { kind: "kg"; obs: string[] } | { kind: "file"; file: string };
export interface ProfileBlock { dataset: string; items: Map<string, { item: string; measure: string; v: Est }>; den: Est | null; src: BlockSource }

/** Ed4 values of one region from region-statistics rows: counts apportioned, other kinds from the mapsTo region. */
export function profileOf(cat: Catalogue, rows: ProfileRow[]): Map<string, ProfileBlock> {
  const out = new Map<string, ProfileBlock>();
  const groups = new Map<string, ProfileRow[]>();
  for (const r of rows) {
    const k = `${r.dataset}|${r.item}|${r.measure}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  // A dataset that counts items has its table total as the row with no item.
  const hasItems = new Set([...rows.filter((r) => r.item).map((r) => r.dataset), ...cat.series.filter((s) => s.item).map((s) => s.dataset.iri)]);
  for (const [k, rs] of groups) {
    const [ds, item, measure] = k.split("|");
    const kind = cat.measures.get(measure)?.kind ?? "count";
    let v: Est;
    if (kind === "count") v = { value: rs.reduce((a, r) => a + r.value * r.ratio, 0), est: rs.length > 1 || rs.some((r) => r.ratio < 1), sources: rs.map((r) => [r.source, r.ratio]) };
    else {
      const main = rs.filter((r) => r.ratio >= 0.5).sort((a, b) => b.ratio - a.ratio)[0];
      if (!main) continue;
      v = { value: main.value, est: main.ratio < 1, sources: [[main.source, main.ratio]] };
    }
    const b = out.get(ds) ?? out.set(ds, { dataset: ds, items: new Map(), den: null, src: { kind: "kg", obs: [] } }).get(ds)!;
    if (b.src.kind === "kg") for (const r of rs) if (r.obs) b.src.obs.push(r.obs);
    if (!item && hasItems.has(ds)) b.den = v;
    else b.items.set(`${item}|${measure}`, { item, measure, v });
  }
  return out;
}

export interface ProfileInput {
  cat: Catalogue; level: string; here: Map<string, ProfileBlock>; parent: Map<string, ProfileBlock> | null; parentLabel: string;
  quality: number; sort: "share" | "lq"; on: string | null;
  /** Datasets whose blocks show every row. */
  expanded: Set<string>;
}

/** ABS releases whose cells, totals included, are randomly adjusted, so parts need not add to the total. */
const PERTURBED = /\/dataset\/(census2021-|cabee-)/;

/** A count in a money unit as dollars: AUD thousand 27,904 is $27.9m. */
function money(v: number, unit: string): string | null {
  if (unit !== "AUD thousand") return null;
  const d = v * 1000;
  return d >= 1e9 ? `$${(d / 1e9).toFixed(1)}b` : d >= 1e6 ? `$${(d / 1e6).toFixed(1)}m` : d >= 1e3 ? `$${Math.round(d / 1e3)}k` : `$${Math.round(d)}`;
}

export function profile(p: ProfileInput): string {
  const { cat } = p;
  let h = "";
  const order = [...p.here.values()].sort((a, b) => (cat.datasets.get(a.dataset)?.title ?? "").localeCompare(cat.datasets.get(b.dataset)?.title ?? ""));
  for (const b of order) {
    const d = cat.datasets.get(b.dataset);
    if (!d || !b.items.size) continue;
    const estimate = [...b.items.values()].some((x) => x.v.est) || !!b.den?.est;
    const srcTip = (v: Est) => v.sources.length ? `${v.sources.length} Ed3 ${v.sources.length === 1 ? "region" : "regions"}: ${v.sources.map(([s, r]) => `${s.replace(/^.*\/ed3\/\w+\//, "")} ${r.toFixed(2)}`).join(", ")}` : "";
    const pill = estimate ? `<span class="pill q${p.quality}" title="${esc(srcTip([...b.items.values()][0]?.v ?? b.den!))}">≈ ${QUALITY[p.quality] || "Good"}</span>` : "";
    const headTip = PERTURBED.test(b.dataset) ? `${d.title}. The ABS randomly adjusts every cell, totals included, so parts may not add to the total.` : d.title;
    const src = `<button class="psrc" data-a="pblock-src" data-v="${esc(b.dataset)}" title="Where these figures come from: provenance, query and RDF">${b.src.kind === "kg" ? "Graph" : "File"}</button>`;
    h += `<div class="sec pblock"><h2 title="${esc(headTip)}"><span class="pt">${esc(shortTitle(d.title))}</span>${pill}${src}</h2>`;
    const den = b.den?.value ?? null;
    const pb = p.parent?.get(b.dataset);
    const pden = pb?.den?.value ?? null;
    const items = [...b.items.values()].map((x) => {
      const s = cat.series.find((z) => z.dataset.iri === b.dataset && (z.item ?? "") === x.item && z.measure.iri === x.measure);
      const m = cat.measures.get(x.measure);
      const share = den && m?.kind === "count" ? x.v.value / den : null;
      const aus = s?.aus != null && s.ausDen ? s.aus / s.ausDen : null;
      const par = pb?.items.get(`${x.item}|${x.measure}`);
      const pshare = par && pden ? par.v.value / pden : null;
      return { x, s, m, share, aus, pshare, lq: share != null && aus ? share / aus : null };
    }).filter((r) => r.m);
    if (den != null) {
      if (p.sort === "lq") items.sort((a, b) => (b.x.v.value >= 10 ? b.lq ?? 0 : 0) - (a.x.v.value >= 10 ? a.lq ?? 0 : 0));
      else items.sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
    }
    // An item with two measures, such as dwellings approved and their value, lists under one
    // heading per measure, so the two numbers are never side by side under the same name.
    const measures = [...new Set(items.map((r) => r.x.measure))];
    const multi = measures.length > 1;
    const open = p.expanded.has(b.dataset);
    const cap = den != null ? 12 : 24;
    const per = open ? Infinity : multi ? Math.max(4, Math.ceil(cap / measures.length)) : cap;
    const maxShare = Math.max(0.0001, ...items.map((r) => Math.max(r.share ?? 0, r.pshare ?? 0, r.aus ?? 0)));
    let hidden = 0;
    for (const mi of measures) {
      const group = items.filter((r) => r.x.measure === mi);
      const shown = group.slice(0, per);
      hidden += group.length - shown.length;
      const gm = cat.measures.get(mi);
      if (multi) h += `<h3 class="pmeas">${esc(gm?.label ?? mi.replace(/^.*\//, ""))}</h3>`;
      for (const r of shown) {
        const name = r.x.item ? c0(cat.items.get(r.x.item) ?? r.x.item.replace(/^.*\//, "")) : r.m?.label ?? r.x.measure;
        const small = r.m?.kind === "count" && r.x.v.value > 0 && r.x.v.value < 5 && /census2021/.test(b.dataset);
        const val = money(r.x.v.value, r.m?.unit ?? "") ?? (r.m?.kind === "count" ? fmt(Math.round(r.x.v.value)) : fmtValue(r.x.v.value, "value", r.s));
        const unit = r.m?.unit && r.m.kind !== "count" ? ` <span class="u">${esc(r.m.unit)}</span>` : "";
        const right = r.share != null
          ? `<span class="num">${p.sort === "lq" && r.lq != null ? `${r.lq.toFixed(1)}×` : `${(r.share * 100).toFixed(r.share < 0.1 ? 1 : 0)}%`}</span>`
          : `<span class="num${small ? " small" : ""}"${small ? ' title="Small Census counts are randomly adjusted"' : ""}>${r.x.v.est ? "≈ " : ""}${esc(val)}${unit}</span>`;
        const tip = `${r.x.v.est ? "≈ " : ""}${val}${r.m?.unit && r.m.kind === "count" && !money(0, r.m.unit) ? ` ${r.m.unit}` : ""}${den != null ? ` of ${fmt(Math.round(den))}` : ""}${r.pshare != null ? ` · ${p.parentLabel} ${(r.pshare * 100).toFixed(1)}%` : ""}${r.aus != null && r.share != null ? ` · Australia ${(r.aus * 100).toFixed(1)}%` : ""}`;
        const bar = r.share != null ? `<span class="pbar"><i style="width:${((r.share / maxShare) * 100).toFixed(1)}%"></i>${r.pshare != null ? `<b class="tk par" style="left:${((r.pshare / maxShare) * 100).toFixed(1)}%"></b>` : ""}${r.aus != null ? `<b class="tk aus" style="left:${((r.aus / maxShare) * 100).toFixed(1)}%"></b>` : ""}</span>` : "";
        const mappable = r.s && r.m?.kind !== "rank";
        h += `<button class="prow${r.s && r.s.id === p.on ? " on" : ""}" ${mappable ? `data-stat="${esc(r.s!.id)}"` : "disabled"} title="${esc(tip)}"><span class="nm${small ? " small" : ""}">${esc(name)}</span>${right}${bar}</button>`;
      }
    }
    if (hidden || open) h += `<button class="pmore" data-a="pblock-more" data-v="${esc(b.dataset)}" aria-expanded="${open}">${open ? "Fewer" : `${fmt(hidden)} more`}</button>`;
    h += `</div>`;
  }
  return h;
}

const c0 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
