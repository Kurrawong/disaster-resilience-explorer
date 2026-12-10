// Types of catalog-canvas.js, built from web/src/catalog-canvas.ts (`vite build --mode catalog` in web/).
export type Term = { type: "uri" | "literal" | "bnode"; value: string; datatype?: string; "xml:lang"?: string };
export interface Catalog {
  tree: unknown;
  describe(iri: string): { p: Term; o: Term }[];
  labels: Map<string, string>;
}
export interface SourceRun { source: string; run: string; job?: string }
export type CanvasElement = HTMLElement & { select?: (id: string) => void };
export function bytes(n: number): string;
export function readCatalog(turtle: string, base: string, runs?: SourceRun[]): Catalog;
export function mount(host: HTMLElement, catalog: Catalog, onSelect: (iri: string) => void): CanvasElement;
