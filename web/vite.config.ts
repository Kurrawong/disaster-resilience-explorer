// Vite builds of the two viewers (dec-viewer-vite-wrybill). wrybill's core and
// canvas are imported from the wrybill checkout beside this repository, by alias
// to their package sources, as rdfproj2's ui/vite.config.ts does; n3, elkjs and
// oxigraph resolve from that checkout's node_modules.
//
// mode canvas: one IIFE script (window.AsgsCanvas) that scripts/build-viewer.mjs
//   puts into the static viewer (option A).
// mode sqlib: sqlib.html, which reads through the sqlib API (option C).
// mode sparql: sparql.html with its script, the Oxigraph WASM and the data
//   files beside it (option B).
// mode catalog: the canvas of the Area Brief's data sources screen, an ES module in
//   pattern/stacks/web/src/vendor/wrybill-canvas. WRYBILL=<dir> builds from another wrybill
//   checkout, such as a `git archive` of one commit.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const here = import.meta.dirname;
const wrybill = process.env.WRYBILL ? resolve(process.env.WRYBILL) : resolve(here, '..', '..', 'wrybill');
/** n3, elkjs and oxigraph come from the wrybill checkout beside this repository. */
const modules = resolve(here, '..', '..', 'wrybill', 'node_modules');
const packages = resolve(wrybill, 'packages');

export default defineConfig(({ mode }) => ({
  root: here,
  base: './',
  logLevel: 'warn',
  publicDir: mode === 'sparql' ? resolve(here, 'public-sparql') : false,
  build: mode === 'catalog'
    ? {
      outDir: resolve(here, '..', 'pattern', 'stacks', 'web', 'src', 'vendor', 'wrybill-canvas'),
      // The directory also holds the module's types and README.
      emptyOutDir: false,
      minify: true,
      lib: { entry: resolve(here, 'src/catalog-canvas.ts'), formats: ['es'], fileName: () => 'catalog-canvas.js' },
      chunkSizeWarningLimit: 8000,
    }
    : mode === 'canvas'
    ? {
      outDir: resolve(here, 'dist-canvas'),
      emptyOutDir: true,
      lib: { entry: resolve(here, 'src/canvas-lib.ts'), formats: ['iife'], name: 'AsgsCanvas', fileName: () => 'asgs-canvas.js' },
      chunkSizeWarningLimit: 8000,
    }
    : mode === 'sqlib'
    ? {
      outDir: resolve(here, 'dist-sqlib'),
      emptyOutDir: true,
      chunkSizeWarningLimit: 8000,
      rolldownOptions: { input: resolve(here, 'sqlib.html') },
    }
    : {
      outDir: resolve(here, 'dist-sparql'),
      emptyOutDir: true,
      chunkSizeWarningLimit: 8000,
      assetsInlineLimit: 0,
      rolldownOptions: { input: resolve(here, 'sparql.html') },
    },
  resolve: {
    alias: [
      ...(mode === 'catalog' ? [{ find: /^elkjs\/lib\/elk\.bundled\.js$/, replacement: resolve(here, 'src/no-elk.ts') }] : []),
      { find: /^@wrybill\/style\/(.+\.css)$/, replacement: `${packages}/style/$1` },
      { find: /^@wrybill\/(style|canvas|core|render)$/, replacement: `${packages}/$1/src/index.ts` },
      { find: /^@wrybill\/core\/n3$/, replacement: `${packages}/core/src/n3.ts` },
      { find: /^n3$/, replacement: resolve(modules, 'n3') },
      { find: /^oxigraph\/(.+)$/, replacement: `${resolve(modules, 'oxigraph')}/$1` },
    ],
  },
  server: { fs: { allow: [here, wrybill, modules] } },
}));
