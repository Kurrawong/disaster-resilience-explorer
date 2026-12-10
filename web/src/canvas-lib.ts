// Option A: a wrybill canvas over the SKOS Turtle bundled in the page.
import '@wrybill/canvas';
import { buildTree, parseTurtle, type View } from '@wrybill/core';

export interface Mounted {
  canvas: HTMLElement & { tree: unknown; view: View; filter: string; select?: (id: string) => void };
  ms: number;
}

/** Parse the Turtle, build the tree and put a <wrybill-canvas> in `host`. */
export function mount(host: HTMLElement, turtle: string, onSelect: (iri: string) => void): Mounted {
  const t0 = performance.now();
  const vocab = parseTurtle(turtle, { lang: 'en', style: 'skos' });
  const tree = buildTree(vocab, 'https://example.org/asgs/ed4/scheme');
  const canvas = document.createElement('wrybill-canvas') as Mounted['canvas'];
  host.replaceChildren(canvas);
  canvas.view = 'nested';
  canvas.tree = tree;
  canvas.addEventListener('select', e => onSelect((e as CustomEvent<{ id: string }>).detail.id));
  return { canvas, ms: performance.now() - t0 };
}
