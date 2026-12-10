// The ArcGIS adapter, src/arcgis/adapter.ts, as the default typecheck sees it. @arcgis/core is not a
// dependency of this package, so tsconfig.json does not read the real module; tsconfig.arcgis.json
// does, with pattern/web's @arcgis/core, and leaves this file out.
declare module "arcgis-engine" {
  export const ArcgisAdapter: new () => import("./adapter.ts").MapAdapter;
}
