// Relative base, so the built page works from any static path. ARCGIS=1 builds the ArcGIS engine
// in (decision arcgis-optional-build), with the @arcgis/core of pattern/web (npm ci there first);
// the default build has MapLibre only and this package does not depend on @arcgis/core.
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const arcgis = process.env.ARCGIS === "1";
export default {
  base: "./",
  define: { __ARCGIS__: JSON.stringify(arcgis), __SQLIB_ENV__: JSON.stringify(process.env.SQLIB_ENV ?? ""),
    __LABEL_CACHE__: JSON.stringify(process.env.LABEL_CACHE ?? "http://127.0.0.1:8787") },
  resolve: {
    alias: arcgis
      ? { "@arcgis/core": path.join(here, "../../web/node_modules/@arcgis/core"), "arcgis-engine": path.join(here, "src/arcgis/adapter.ts") }
      : {},
  },
  server: { fs: { allow: [path.join(here, "../..")] } },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 10000, target: "es2022" },
};
