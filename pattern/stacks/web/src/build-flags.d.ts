// Set by vite.config.js from the environment at build time.
/** true when the page is built with ARCGIS=1: the ArcGIS engine and its assets are in the build. */
declare const __ARCGIS__: boolean;
/** SQLIB_ENV at build time: the sqlib environment the study library runs in ("" for current versions). */
declare const __SQLIB_ENV__: string;
/** LABEL_CACHE at build time: the label cache the page asks first ("" for none). The ?labels= URL option overrides it. */
declare const __LABEL_CACHE__: string;
declare module "*.ttl?raw" { const text: string; export default text; }
