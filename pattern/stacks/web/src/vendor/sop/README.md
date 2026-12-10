# Vendored: SOP MapLibre reader

From https://github.com/Esri/spatially-optimized-parquet at 800b247, `viewer/src/maplibre/sop/`
(Apache-2.0, `LICENSE`). The same commit the pattern build writes with.

Local changes, each marked "Local change" in the code:

- `Query.ts` reads the `fid` leaf for the matched rows and sets it as the feature id and the
  `fid` property, so MapLibre `feature-state` can style hits.
- `Query.ts` exposes its range reader.
- `metadata.ts` has `formatRatio` inline in place of the viewer's `common/formatNumber.ts`.
- `geojson.ts` allows the `id` and `fid` property.
- `pbf.ts` appends packed lengths and coordinates in a loop, not with `push(...values)`, which
  overflowed the call stack on a large polygon (seen on SA2 near Ballarat at zoom 12).

Hyparquet stays at 1.27.1: `PhysicalLeafReader.ts` imports its internal modules.
