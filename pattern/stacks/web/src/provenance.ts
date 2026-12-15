// The provenance panel (Claude Doc "Area Brief demo: story and UI review", provenance panel): the
// lineage of the figure picked in the study panel, as a flow from the source download at the top to
// the result at the bottom, on the left half, with the record of the box picked on the right half. Source, ingest and KG come from the stored query provenance-of over the KG entities the
// figure's query read; derivation and result come from the study graph (StudyPanel.trace). Every box
// opens its record below the columns: wrybill's resource view (vendored in ./wrybill) of the box's
// IRI, its triples read from the study store and the KG, every IRI named by the label cache, and
// links to what the triples cannot hold, such as the job file. Collapsed, the panel is one line
// naming the origin.
import type { Kg } from "./kg.ts";
import type { Trace, TraceStep } from "./study.ts";
import { renderResource, type Term } from "./wrybill/resource.ts";

type Kind = "ingested" | "observed" | "calculated" | "inferred";
interface Box { id: string; title: string; sub?: string; kind: Kind; iri?: string; links: [string, string][]; record?: [string, string][]; query?: TraceStep["query"] }
type Describe = (iri: string) => Promise<{ p: Term; o: Term }[]>;

const REPO = "https://github.com/Kurrawong/disaster-resilience-explorer";
const STAT_DS = "https://example.org/asgs/stat/dataset/";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const tail = (s: string) => decodeURIComponent(s.replace(/^.*[/#:]/, ""));

export class ProvenancePanel {
  private trace: Trace | null = null;
  private cols: Box[][] = [[], [], [], [], []];
  /** Arrows of the flow, as pairs of box ids. */
  private edges: [string, string][] = [];
  private flowSize = new ResizeObserver(() => { this.layout(); this.arrows(); });
  private loading = false;
  private open: string | null = null;
  /** Folded to its bar until the reader opens it; a new figure does not open it. */
  private collapsed = true;
  /** Whether the bar stays on with no figure picked: while a study is open. */
  private active = false;
  private token = 0;
  /** The resources opened in the record, the box's IRI first; the last is shown. */
  private trail: string[] = [];
  private view = "";
  /** How a query step's SPARQL shows: with the call's values in its VALUES rows, or as stored. */
  private qmode: "values" | "template" = "values";
  private editor: { destroy(): void } | null = null;
  private resTicket = 0;

  /** onClose runs when the panel's own close button hides it; study describes a resource in the study store. */
  constructor(private root: HTMLElement, private kg: Kg, private onClose?: () => void, private study?: Describe) {
    root.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("a[data-res]") as HTMLElement | null;
      if (a && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).metaKey) {
        e.preventDefault();
        const to = a.dataset.res!;
        const i = this.trail.indexOf(to);
        if (i >= 0) this.trail.length = i + 1; else this.trail.push(to);
        void this.describe();
        return;
      }
      const b = (e.target as HTMLElement).closest("[data-p]") as HTMLElement | null;
      if (!b && this.trace && (e.target as HTMLElement).closest(".phead")) { this.collapsed = !this.collapsed; this.render(); return; }
      if (!b) return;
      if (b.dataset.p === "close") { this.show(null); this.onClose?.(); }
      else if (b.dataset.p === "toggle") { this.collapsed = !this.collapsed; this.render(); }
      else if (b.dataset.p === "box") this.pickBox(b.dataset.v!);
      else if (b.dataset.p === "qmode") { this.qmode = b.dataset.v === "template" ? "template" : "values"; this.render(); }
    });
  }

  /** The last resource of the trail, from the study store and the KG, drawn as wrybill draws it. */
  private async describe() {
    const my = ++this.resTicket;
    const iri = this.trail.at(-1);
    if (!iri) return;
    const [here, there] = await Promise.all([this.study?.(iri).catch(() => []) ?? [], this.kg.describe(iri).catch(() => [])]);
    const seen = new Set<string>(), rows: { p: Term; o: Term }[] = [];
    for (const r of [...here, ...there]) { const k = `${r.p.value} ${r.o.type} ${r.o.value}`; if (!seen.has(k)) { seen.add(k); rows.push(r); } }
    const prev = this.trail.at(-2);
    const labels = await this.kg.names.many([iri, ...(prev ? [prev] : []), ...rows.flatMap((r) => [r.p.value, ...(r.o.type === "uri" ? [r.o.value] : [])])]);
    if (my !== this.resTicket) return;
    this.view = String(renderResource(iri, rows, labels, prev ? { iri: prev, label: labels.get(prev) || prev } : undefined));
    this.render();
  }

  /** Keep the bar at the bottom of the map, with or without a figure; off hides it. */
  setActive(on: boolean) {
    this.active = on;
    if (!this.trace) this.idle();
  }

  private idle() {
    this.root.hidden = !this.active;
    this.root.classList.add("folded", "empty");
    this.root.title = "Pick a figure, area or flag to see where it came from";
    this.root.innerHTML = `<div class="phead" aria-disabled="true"><span class="pill">Provenance</span><span class="porigin"></span><button class="ptog" disabled aria-expanded="false">▴</button></div>`;
  }

  /** Show the lineage of a figure in the bar, folded unless the reader opened it; null empties it. */
  show(t: Trace | null, open = false) {
    const token = ++this.token;
    if (open && t) this.collapsed = false;
    this.trace = t;
    this.open = null;
    if (!t) return this.idle();
    this.root.hidden = false;
    this.root.classList.remove("empty");
    this.root.title = "";
    // The links of a study step: what it ran, in sqlib or on GitHub.
    const step = (x: TraceStep, id: string): Box => ({ id, title: x.title, sub: x.sub, kind: x.kind, iri: x.iri, record: x.record, query: x.query,
      links: x.record.filter(([, v]) => /^https?:\/\//.test(v) && !v.startsWith("https://example.org/")) });
    const derivation = t.derivation.map((x, i) => step(x, `d${i}`));
    const result = [step(t.result, "r")];
    this.cols = [[], t.ingest.map((x, i) => step(x, `i${i}`)), [], derivation, result];
    this.edges = this.link([]);
    this.loading = t.entities.length > 0;
    // Opened from a region panel block: the step that read the figures, with its query and links.
    this.pickBox(open && derivation.length ? "d0" : "r");
    if (!this.loading) return;
    void this.lineage(t).then((c) => {
      if (token !== this.token) return;
      this.cols = [c.sources, [...c.runs, ...t.ingest.map((x, i) => step(x, `i${i}`))], c.entities, derivation, result];
      this.edges = this.link(c.pairs);
      this.loading = false;
      this.render();
    }, () => {
      if (token !== this.token) return;
      this.loading = false;
      this.render();
    });
  }

  /** Source, ingest and KG boxes from provenance-of, with names from the label cache. */
  private async lineage(t: Trace): Promise<{ sources: Box[]; runs: Box[]; entities: Box[]; pairs: [string, string][] }> {
    const rows = await this.kg.provenanceOf(t.entities);
    const names = await this.kg.names.many(rows.flatMap((r) => [r.entity, r.publisher, r.license]).filter(Boolean));
    const name = (i?: string) => (i ? names.get(i) || (/^https?:\/\/[^/]+\/?$/.test(i) ? new URL(i).hostname.replace(/^www\./, "") : tail(i)) : "");
    const sources = new Map<string, Box>(), runs = new Map<string, Box>(), entities = new Map<string, Box>();
    for (const r of rows) {
      if (!entities.has(r.entity)) entities.set(r.entity, {
        id: `k${entities.size}`, title: name(r.entity), sub: [r.temporal, r.entity.startsWith(STAT_DS) ? "dataset" : "graph"].filter(Boolean).join(" · "), kind: "ingested",
        iri: r.entity, links: [["provenance-of", this.kg.toolUrl("provenance-of", { entity: r.entity, f: "json" })]],
      });
      if (r.run && !runs.has(r.run)) {
        const job = r.job ? (r.entity.startsWith(STAT_DS) ? `${REPO}/blob/main/pattern/stats/jobs/${r.job}.json` : r.job) : "";
        runs.set(r.run, {
          id: `i${runs.size}r`, title: r.job || tail(r.run), sub: r.rows ? `${Number(r.rows).toLocaleString("en-AU")} rows` : undefined, kind: "ingested",
          iri: r.run, links: job.startsWith("https://") ? [["Job file", job]] : [],
        });
      }
      if (r.source && !sources.has(r.source)) sources.set(r.source, {
        id: `s${sources.size}`, title: tail(r.sourceUrl || r.source), sub: name(r.publisher), kind: "ingested",
        iri: r.source, links: [],
      });
    }
    const pairs = new Set<string>();
    for (const r of rows) {
      const s = r.source && sources.get(r.source), u = r.run && runs.get(r.run), e = entities.get(r.entity);
      if (s && u) pairs.add(`${s.id} ${u.id}`);
      if (u && e) pairs.add(`${u.id} ${e.id}`);
    }
    const list = [...sources.values()];
    if (t.source) list.push({ id: "sh", title: t.source.title, sub: t.source.license ? name(t.source.license) : undefined, kind: "ingested",
      iri: t.source.iri, links: [] });
    return { sources: list, runs: [...runs.values()], entities: [...entities.values()], pairs: [...pairs].map((x) => x.split(" ") as [string, string]) };
  }

  /** Open a box's record on the right. */
  private pickBox(id: string) {
    this.open = id;
    const box = this.cols.flat().find((x) => x.id === id);
    this.trail = box?.iri ? [box.iri] : [];
    this.view = "";
    this.render();
    void this.describe();
  }

  /** The arrows: source to run to KG entity (from provenance-of), the hazard source and each study
   *  ingest into the first step that reads them, then down the derivation to the result. */
  private link(pairs: [string, string][]): [string, string][] {
    const [src, ing, kg, der] = this.cols;
    const out = [...pairs];
    const studyIngest = ing.filter((b) => !b.id.endsWith("r"));
    for (const i of studyIngest) for (const k of kg) out.push([i.id, k.id]);
    for (const s of src.filter((b) => b.id === "sh")) if (der[0]) out.push([s.id, der[0].id]);
    // The KG entities feed the step that queries them: the one after the weights.
    const reader = der[1] ?? der[0];
    if (reader) for (const k of kg) out.push([k.id, reader.id]);
    if (!kg.length && reader) for (const i of studyIngest) out.push([i.id, reader.id]);
    for (let n = 1; n < der.length; n++) out.push([der[n - 1].id, der[n].id]);
    if (der.length) out.push([der.at(-1)!.id, "r"]);
    return out;
  }

  /** The open box's query in CodeMirror, loaded with the inspector on first use. */
  private mountQuery() {
    this.editor?.destroy();
    this.editor = null;
    const q = this.cols.flat().find((b) => b.id === this.open)?.query;
    const host = this.root.querySelector(".pq .pcode") as HTMLElement | null;
    if (!q || !host) return;
    const ticket = ++this.qTicket;
    void import("./inspector.ts").then((m) => {
      if (ticket !== this.qTicket || !host.isConnected) return;
      this.editor = m.mountSparql(host, this.qmode === "values" ? m.withValues(q.text, q.params) : q.text);
    });
  }
  private qTicket = 0;

  private render() {
    const t = this.trace;
    if (!t) return;
    const from = [...new Set(this.cols[0].map((b) => (b.id === "sh" ? b.title : b.sub)).filter(Boolean))];
    const origin = [from.join(", "), this.cols[2].map((b) => b.title).join(", "), t.derivation.map((d) => d.title).join(" → ")].filter(Boolean).join(" · ");
    let h = `<div class="phead"><span class="pill">Provenance</span><b>${esc(t.label)}</b><span class="num">${esc(t.value)}</span>
      <span class="porigin" title="${esc(origin)}">${this.loading ? "…" : esc(origin)}</span>
      <button class="ptog" data-p="toggle" aria-expanded="${!this.collapsed}" title="${this.collapsed ? "Expand" : "Collapse"}">${this.collapsed ? "▴" : "▾"}</button></div>`;
    this.root.classList.toggle("folded", this.collapsed);
    if (!this.collapsed) {
      const boxHtml = (b: Box) => `<button class="pbox ${b.kind}${this.open === b.id ? " on" : ""}" data-p="box" data-v="${b.id}" title="${esc(`${b.title}, ${b.kind}`)}">
          <b>${esc(b.title)}</b>${b.sub ? `<small>${esc(b.sub)}</small>` : ""}</button>`;
      const flow = `<div class="pcanvas">${this.cols.flat().map(boxHtml).join("")}${this.loading ? `<div class="pnone">…</div>` : ""}</div>`;
      const box = this.cols.flat().find((b) => b.id === this.open);
      let rec = "";
      if (box) {
        const links = box.links.length ? `<div class="plinks">${box.links.map(([k, v]) => `<a class="btn" href="${esc(v)}" target="_blank" rel="noopener">${esc(k)}</a>`).join("")}</div>` : "";
        // A box with no IRI (a query step, the priority job) shows what the study recorded for it.
        const plain = box.record?.filter(([, v]) => v) ?? [];
        const code = box.query ? `<div class="pq"><div class="seg" role="group" aria-label="Show"><button data-p="qmode" data-v="values" aria-pressed="${this.qmode === "values"}">With values</button><button data-p="qmode" data-v="template" aria-pressed="${this.qmode === "template"}">Template</button></div><div class="pcode"></div></div>` : "";
        rec = links + code + (box.iri ? this.view || `<div class="pnone">…</div>`
          : `<article class="wres"><header><div class="eyebrow">${esc(box.sub ?? "")}</div><h3>${esc(box.title)}</h3></header>${
            plain.length ? `<dl class="props">${plain.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${/^https?:\/\//.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</dd>`).join("")}</dl>` : ""}</article>`);
      }
      h += `<div class="pbody"><div class="pflow"><svg class="parrows" aria-hidden="true"><defs><marker id="parr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z"/></marker></defs></svg><div class="pkey">${(["ingested", "observed", "calculated", "inferred"] as Kind[]).filter((k) => k !== "observed" || t.derivation.some((b) => b.kind === "observed")).map((k) => `<span class="${k}"><i></i>${k}</span>`).join("")}</div>${flow}</div>
        <div class="prec">${rec}</div></div>`;
    }
    this.root.innerHTML = h;
    this.mountQuery();
    const fl = this.root.querySelector(".pflow");
    this.flowSize.disconnect();
    if (fl) { this.flowSize.observe(fl); this.layout(); this.arrows(); }
  }

  /** A layered layout of the flow: each box one row below the lowest box it comes from (its longest
   *  path from a source), so chains that do not meet run side by side; within a row, boxes sit under
   *  the mean of their parents, and the sources over the mean of their children. */
  private layout() {
    const fl = this.root.querySelector(".pflow") as HTMLElement | null;
    const cv = fl?.querySelector(".pcanvas") as HTMLElement | null;
    if (!fl || !cv) return;
    const els = new Map([...cv.querySelectorAll<HTMLElement>(".pbox")].map((e) => [e.dataset.v!, e]));
    const ids = [...els.keys()];
    const preds = new Map(ids.map((i) => [i, [] as string[]])), succs = new Map(ids.map((i) => [i, [] as string[]]));
    for (const [a, b] of this.edges) if (els.has(a) && els.has(b)) { preds.get(b)!.push(a); succs.get(a)!.push(b); }
    const rank = new Map(ids.map((i) => [i, 0]));
    for (let n = 0; n < ids.length; n++) for (const i of ids) for (const p of preds.get(i)!) rank.set(i, Math.max(rank.get(i)!, rank.get(p)! + 1));
    const rows: string[][] = [];
    for (const i of ids) (rows[rank.get(i)!] ??= []).push(i);
    const GAP = 8, ROW = 22, avail = Math.max(160, fl.clientWidth - 12);
    const per = Math.max(1, ...rows.map((r) => r?.length ?? 0));
    const w = Math.max(72, Math.min(180, (avail - (per - 1) * GAP) / per));
    const cx = new Map<string, number>();
    const mean = (xs: string[]) => { const v = xs.filter((x) => cx.has(x)).map((x) => cx.get(x)!); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
    const place = (row: string[], want: (i: string) => number) => {
      const t = row.map((i, n) => ({ i, x: want(i), n }));
      const known = t.filter((x) => !Number.isNaN(x.x));
      const mid = known.length ? known.reduce((a, b) => a + b.x, 0) / known.length : avail / 2;
      for (const x of t) if (Number.isNaN(x.x)) x.x = mid + (x.n - (row.length - 1) / 2) * (w + GAP);
      t.sort((a, b) => a.x - b.x || a.n - b.n);
      // Push apart left to right, then pull back inside the width.
      let prev = -Infinity;
      for (const x of t) { x.x = Math.max(x.x, prev + w + GAP, w / 2); prev = x.x; }
      const over = prev + w / 2 - avail;
      if (over > 0) for (const x of t) x.x -= over;
      for (let n = 0; n < t.length; n++) t[n].x = Math.max(t[n].x, n ? t[n - 1].x + w + GAP : w / 2);
      row.splice(0, row.length, ...t.map((x) => x.i));
      for (const x of t) cx.set(x.i, x.x);
    };
    for (const row of rows) if (row) place(row, (i) => mean(preds.get(i)!));
    if (rows[0]) place(rows[0], (i) => mean(succs.get(i)!));
    let y = 0;
    for (const row of rows) {
      if (!row) continue;
      for (const i of row) { const e = els.get(i)!; e.style.width = `${w}px`; e.style.left = `${cx.get(i)! - w / 2}px`; }
      const h = Math.max(...row.map((i) => els.get(i)!.offsetHeight));
      for (const i of row) els.get(i)!.style.top = `${y + (h - els.get(i)!.offsetHeight) / 2}px`;
      y += h + ROW;
    }
    cv.style.height = `${Math.max(0, y - ROW)}px`;
    cv.style.width = `${Math.max(...[...cx.values()].map((x) => x + w / 2), 0)}px`;
  }

  /** Draw the arrows between the boxes of the flow, from the bottom of one to the top of the next. */
  private arrows() {
    const fl = this.root.querySelector(".pflow") as HTMLElement | null;
    const svg = fl?.querySelector("svg.parrows") as SVGSVGElement | null;
    if (!fl || !svg) return;
    const base = fl.getBoundingClientRect();
    svg.setAttribute("width", String(fl.scrollWidth));
    svg.setAttribute("height", String(fl.scrollHeight));
    const at = (id: string) => {
      const el = fl.querySelector(`.pbox[data-v="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left - base.left + fl.scrollLeft + r.width / 2, top: r.top - base.top + fl.scrollTop, bottom: r.bottom - base.top + fl.scrollTop };
    };
    const paths: string[] = [];
    for (const [a, b] of this.edges) {
      const p = at(a), q = at(b);
      if (!p || !q) continue;
      const on = this.open === a || this.open === b ? " on" : "";
      const m = Math.min((p.bottom + q.top) / 2, p.bottom + 30);
      paths.push(`<path class="pa${on}" d="M${p.x} ${p.bottom} C${p.x} ${m} ${q.x} ${Math.max(m, q.top - 30)} ${q.x} ${q.top - 1}" marker-end="url(#parr)"/>`);
    }
    svg.querySelectorAll("path.pa").forEach((x) => x.remove());
    svg.insertAdjacentHTML("beforeend", paths.join(""));
  }
}
