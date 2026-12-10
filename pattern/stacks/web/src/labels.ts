// Names of IRIs for the page: the label cache (rdf-label-cache, decision kg-labels-from-label-cache)
// first, then the stored query labels for the IRIs it does not hold. Queries return IRIs only.
import { createLabelClient, type LabelClient } from "@rdf-label-cache/client";

const params = new URLSearchParams(location.search);
/** The label cache: ?labels=<url>, else LABEL_CACHE at build time (the one beside the demo on monstera); empty for none. */
export const LABEL_CACHE = (params.get("labels") ?? __LABEL_CACHE__).replace(/\/$/, "");

/** skos:prefLabel, rdfs:label, dcterms:title, schema:name: the order the cache's client prefers. */
const ORDER = ["http://www.w3.org/2004/02/skos/core#prefLabel", "http://www.w3.org/2000/01/rdf-schema#label",
  "http://purl.org/dc/terms/title", "http://schema.org/name"];

/** The labels query, for IRIs the cache does not hold: rows of (iri, p, label). */
export type LabelQuery = (iris: string[]) => Promise<Record<string, string>[]>;

export class Labels {
  private memo = new Map<string, Promise<string | null>>();
  private client: Promise<LabelClient | null>;

  constructor(private query: LabelQuery, base = LABEL_CACHE) {
    // One probe, given 2 s: with no cache answering, every name comes from the labels query.
    this.client = !base ? Promise.resolve(null)
      : fetch(`${base}/context/labels-v1.json`, { signal: AbortSignal.timeout(2000) }).then((r) => (r.ok ? createLabelClient({ base }) : null), () => null);
  }

  /** IRI to name; an IRI with no name maps to "". */
  async many(iris: Iterable<string>): Promise<Map<string, string>> {
    const all = [...new Set(iris)].filter(Boolean);
    const want = all.filter((i) => !this.memo.has(i));
    if (want.length) {
      const batch = this.fetch(want);
      for (const i of want) this.memo.set(i, batch.then((m) => m.get(i) ?? null));
    }
    const got = await Promise.all(all.map((i) => this.memo.get(i)!));
    return new Map(all.map((i, n) => [i, got[n] ?? ""]));
  }

  async one(iri: string): Promise<string> {
    return (await this.many([iri])).get(iri) ?? "";
  }

  private async fetch(iris: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const client = await this.client;
    if (client) {
      const r = await client.resolveMany(iris).catch(() => ({} as Record<string, string | null>));
      for (const [i, l] of Object.entries(r)) if (l) out.set(i, l);
    }
    const miss = iris.filter((i) => !out.has(i));
    for (let n = 0; n < miss.length; n += 50) {
      const rows = await this.query(miss.slice(n, n + 50)).catch(() => []);
      const best = new Map<string, number>();
      for (const r of rows) {
        const rank = ORDER.indexOf(r.p);
        if (!best.has(r.iri) || rank < best.get(r.iri)!) { best.set(r.iri, rank); out.set(r.iri, r.label); }
      }
    }
    return out;
  }
}
