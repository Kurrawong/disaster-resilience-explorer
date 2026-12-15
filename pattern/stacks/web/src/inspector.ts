// The query inspector: the stored query behind a recent call, as its template or with the call's
// values in its VALUES slots, the parameters to edit, and a run that shows the raw results.
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { sparql } from "@codemirror/legacy-modes/mode/sparql";
import type { Kg } from "./kg.ts";
import { queryLink, toolArguments } from "./sqlibui.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
type Call = Kg["calls"][number];

/** A SPARQL term for a parameter value: an IRI when it looks like one, else a string literal. */
function term(v: string): string {
  if (/^(https?|urn):[^\s<>"{}|^`\\]+$/.test(v)) return `<${v}>`;
  if (/^-?\d+(\.\d+)?$/.test(v)) return v;
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

/** The template with each parameter's value in its VALUES slot (display only; the server binds them). */
export function withValues(text: string, params: Record<string, string>): string {
  return text.replace(/VALUES\s*(\?\w+|\((?:\s*\?\w+)+\s*\))\s*\{\s*(\(?(?:\s*UNDEF)+\s*\)?)\s*\}/g, (all, vars: string) => {
    const names = vars.replace(/[()]/g, " ").trim().split(/\s+/).map((v) => v.slice(1));
    if (!names.some((n) => n in params)) return all;
    const row = names.map((n) => (n in params ? term(params[n]) : "UNDEF")).join(" ");
    return names.length === 1 ? `VALUES ${vars} { ${row} }` : `VALUES ${vars} { (${row}) }`;
  });
}

/** A read-only SPARQL editor in host, with the inspector's highlighting; destroy() removes it. */
export function mountSparql(host: HTMLElement, doc: string): EditorView {
  return new EditorView({
    parent: host,
    state: EditorState.create({ doc, extensions: [basicSetup, StreamLanguage.define(sparql), EditorState.readOnly.of(true), EditorView.lineWrapping] }),
  });
}

export class Inspector {
  private view: EditorView | null = null;
  private text = "";
  private call: Call | null = null;
  private params: Record<string, string> = {};
  private mode: "template" | "values" = "values";

  constructor(private root: HTMLElement, private kg: Kg) {
    root.addEventListener("click", (e) => this.onClick(e));
    root.addEventListener("change", (e) => this.onChange(e));
  }

  get open() { return !this.root.hidden; }

  toggle() {
    this.root.hidden = !this.root.hidden;
    if (!this.root.hidden) this.render();
  }

  /** The recent calls, newest first, one per tool and parameter set; the map's fid lists excluded. */
  private recent(): Call[] {
    const seen = new Set<string>();
    const out: Call[] = [];
    for (const c of [...this.kg.calls].reverse()) {
      const key = c.tool + JSON.stringify(c.params);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
      if (out.length >= 25) break;
    }
    return out;
  }

  render() {
    const calls = this.recent();
    if (!this.call || !calls.includes(this.call)) this.call = calls[0] ?? null;
    if (!this.call) {
      this.root.innerHTML = `<div class="ihead"><b>Queries</b><button class="x" data-i="close" aria-label="Close">×</button></div><p class="crumbs">No queries yet</p>`;
      return;
    }
    this.params = Object.fromEntries(Object.entries(this.call.params).map(([k, v]) => [k, Array.isArray(v) ? v.join("\n") : v]));
    const opts = calls.map((c, i) => `<option value="${i}"${c === this.call ? " selected" : ""}>${esc(c.tool)} · ${Math.round(c.ms)} ms</option>`).join("");
    this.root.innerHTML = `<div class="ihead"><b>Query</b><select data-i="pick" aria-label="Recent call">${opts}</select>
      <div class="seg" role="group" aria-label="Show"><button data-i="mode" data-v="values" aria-pressed="${this.mode === "values"}">With values</button><button data-i="mode" data-v="template" aria-pressed="${this.mode === "template"}">Template</button></div>
      <button class="x" data-i="close" aria-label="Close" title="Close">×</button></div>
      <div class="icode"></div>
      <div class="iparams"><table>${Object.entries(this.params).map(([k, v]) => `<tr><th>${esc(k)}</th><td><input data-i="param" data-k="${esc(k)}" value="${esc(v)}"></td></tr>`).join("")}</table>
      <button class="btn primary" data-i="run">Run</button><button class="btn" data-i="sqlib" title="This query in sqlib, with these values">Open in sqlib</button><span class="crumbs" data-i="status"></span></div>
      <div class="iresult"></div>`;
    void this.load(this.call.tool);
  }

  private async load(tool: string) {
    this.text = await this.kg.queryText(tool).catch((e) => `# ${(e as Error).message}`);
    this.show();
  }

  private show() {
    const doc = this.mode === "values" ? withValues(this.text, this.params) : this.text;
    const host = this.root.querySelector(".icode") as HTMLElement;
    this.view?.destroy();
    this.view = mountSparql(host, doc);
  }

  private async run() {
    const status = this.root.querySelector('[data-i="status"]') as HTMLElement;
    const out = this.root.querySelector(".iresult") as HTMLElement;
    status.textContent = "Running";
    const r = await this.kg.runRaw(this.call!.tool, this.params);
    let rows: Record<string, { value: string }>[] = [];
    let vars: string[] = [];
    try {
      const j = JSON.parse(r.body) as { head: { vars: string[] }; results: { bindings: Record<string, { value: string }>[] } };
      vars = j.head.vars;
      rows = j.results.bindings;
    } catch {
      status.textContent = `${Math.round(r.ms)} ms`;
      out.innerHTML = `<pre>${esc(r.body.slice(0, 4000))}</pre>`;
      return;
    }
    status.textContent = `${rows.length.toLocaleString("en-AU")} rows · ${Math.round(r.ms)} ms`;
    out.innerHTML = `<table><tr>${vars.map((v) => `<th>${esc(v)}</th>`).join("")}</tr>${rows.slice(0, 200).map((b) => `<tr>${vars.map((v) => `<td>${esc(b[v]?.value ?? "")}</td>`).join("")}</tr>`).join("")}</table>`;
  }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null;
    if (!b) return;
    if (b.dataset.i === "close") this.toggle();
    else if (b.dataset.i === "mode") {
      this.mode = b.dataset.v === "template" ? "template" : "values";
      this.root.querySelectorAll('[data-i="mode"]').forEach((x) => x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.v === this.mode)));
      this.show();
    } else if (b.dataset.i === "run") void this.run();
    else if (b.dataset.i === "sqlib" && this.call) {
      // The window opens before the await, so the browser does not block it as a popup.
      const w = window.open("", "_blank");
      void queryLink(`urn:asgs-pattern:query:${this.call.tool}`, { backend: "urn:asgs-pattern:backend:fuseki", arguments: toolArguments(this.text, this.params) })
        .then((u) => { if (w) w.location.href = u; });
    }
  }

  private onChange(e: Event) {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.dataset.i === "pick") {
      this.call = this.recent()[Number(t.value)] ?? null;
      this.render();
    } else if (t.dataset.i === "param") {
      this.params[t.dataset.k!] = t.value;
      if (this.mode === "values") this.show();
    }
  }
}
