// The data sources screen (decision data-sources-dcat-file-on-wrybill-canvas): every dataset the
// demo loads, from the DCAT file pattern/catalog/catalog.ttl, drawn on wrybill's canvas with a card
// per dataset under its theme. The stored query source-runs gives the sqlib etl runs that read each
// download, from the KG's prov graph: a card's last row names their jobs, and a record lists the
// runs below its own triples. A card, a job or a link in a record opens that resource's record
// beside the canvas, in the resource view the provenance panel uses: from the file for the
// catalogue's own resources, else from the KG (resource-describe), so a run leads on to the files
// it wrote and the decisions behind it. An IRI neither holds opens in a new tab. The canvas, n3 and the file load with the screen's first opening.
import { html, url } from "./wrybill/html.ts";
import { renderResource, type Term } from "./wrybill/resource.ts";
import type { Kg } from "./kg.ts";
import type { Catalog, SourceRun } from "./vendor/wrybill-canvas/catalog-canvas.js";

const CATALOG = "https://example.org/asgs/catalog";
const DCAT = "http://www.w3.org/ns/dcat#";

export class SourcesScreen {
  private loaded: Promise<Catalog> | null = null;
  private trail: string[] = [];
  private catalog: Catalog | null = null;
  private runs: SourceRun[] = [];

  constructor(private root: HTMLElement, private kg: () => Kg | undefined) {
    root.innerHTML = `<div class="srccanvas"></div><aside class="srcrec" hidden></aside>`;
    root.querySelector(".srcrec")!.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-res]");
      if (!a) return;
      const iri = a.dataset.res!;
      e.preventDefault();
      if (a.classList.contains("back")) { this.trail.pop(); void this.record(); return; }
      void this.known(iri).then((ok) => {
        if (ok) { this.trail.push(iri); void this.record(); }
        else if (/^https?:/.test(iri)) window.open(iri, "_blank", "noopener");
      });
    });
  }

  get isOpen() { return !this.root.hidden; }

  async open() {
    this.root.hidden = false;
    this.loaded ??= Promise.all([import("./vendor/wrybill-canvas/catalog-canvas.js"), import("../../../catalog/catalog.ttl?raw")])
      .then(async ([lib, ttl]) => {
        const first = lib.readCatalog(ttl.default, CATALOG);
        const sources = [...new Set(first.describe(CATALOG).filter((r) => r.p.value === DCAT + "dataset")
          .flatMap((d) => first.describe(d.o.value)).filter((r) => r.p.value === DCAT + "distribution").map((r) => r.o.value))];
        // With no KG answering in 5 s, the cards are drawn without their runs.
        const rows = await Promise.race([this.kg()?.sourceRuns(sources) ?? [], new Promise<never[]>((ok) => setTimeout(() => ok([]), 5000))])
          .catch(() => []);
        this.runs = rows.map((r) => ({ source: r.source, run: r.run, job: r.job }));
        const catalog = lib.readCatalog(ttl.default, CATALOG, this.runs);
        lib.mount(this.root.querySelector<HTMLElement>(".srccanvas")!, catalog, (iri) => {
          const dataset = catalog.describe(iri).some((r) => r.p.value === DCAT + "theme");
          if (!dataset && !this.runs.some((r) => r.run === iri)) return;
          this.trail = [iri];
          void this.record();
        });
        return catalog;
      });
    this.catalog = await this.loaded;
  }

  close() { this.root.hidden = true; }

  /** Whether the file or the KG holds triples about `iri`, so its record can open in place; any
   *  other IRI, such as a landing page, opens in a new tab when it is a web address. */
  private async known(iri: string): Promise<boolean> {
    if (this.catalog?.describe(iri).length) return true;
    const rows = await this.kg()?.describe(iri).catch(() => []) ?? [];
    return rows.length > 0;
  }

  /** The runs that read a dataset's downloads, or a download itself. */
  private runsOf(iri: string): SourceRun[] {
    const cat = this.catalog!;
    const sources = new Set([iri, ...cat.describe(iri).filter((r) => r.p.value === DCAT + "distribution").map((r) => r.o.value)]);
    return this.runs.filter((r) => sources.has(r.source));
  }

  /** The last resource of the trail: names from the file first, then the label cache. */
  private async record() {
    const rec = this.root.querySelector<HTMLElement>(".srcrec")!;
    const iri = this.trail.at(-1), cat = this.catalog, kg = this.kg();
    if (!iri || !cat) { rec.hidden = true; return; }
    let rows: { p: Term; o: Term }[] = cat.describe(iri);
    if (!rows.length && kg) rows = await kg.describe(iri).catch(() => []);
    const runs = this.runsOf(iri);
    const prev = this.trail.at(-2);
    const iris = [iri, ...(prev ? [prev] : []), ...runs.map((r) => r.run), ...rows.flatMap((r) => [r.p.value, ...(r.o.type === "uri" ? [r.o.value] : [])])];
    const labels = new Map(iris.map((i) => [i, cat.labels.get(i) ?? ""]));
    const missing = iris.filter((i) => !labels.get(i));
    const more = await kg?.names.many(missing).catch(() => new Map<string, string>());
    for (const [i, l] of more ?? []) if (l) labels.set(i, l);
    if (iri !== this.trail.at(-1)) return;
    const processed = runs.length ? html`<section class="wres"><h4>Processed by</h4><ul class="srcruns">${runs.map((r) =>
      html`<li><a href="${url(r.run)}" data-res="${r.run}">${labels.get(r.run) || r.job || r.run}</a></li>`)}</ul></section>` : "";
    rec.innerHTML = String(renderResource(iri, rows, labels, prev ? { iri: prev, label: labels.get(prev) || prev } : undefined)) + String(processed);
    rec.hidden = false;
  }
}
