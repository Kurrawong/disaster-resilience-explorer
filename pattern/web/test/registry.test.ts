import { test } from "node:test";
import assert from "node:assert/strict";
import { cellEdgeMetres, cellResForView, registryFromManifest } from "../src/layer-registry.ts";
import { featureFromRows } from "../src/sqlib-client.ts";
import { luceneText } from "../src/search-client.ts";

test("registry from the pattern-build manifest", () => {
  const r = registryFromManifest({
    release: "ed4-pattern-1",
    layers: {
      sa2: { file: "sa2.sop.parquet", features: 2571, featuresWithGeometry: 2552 },
      mb: { file: "mb.sop.parquet", featuresWithGeometry: 368000, cellOverviews: { "6": "cells-mb-r6.sop.parquet", "5": "cells-mb-r5.sop.parquet" } },
    },
    cells: { "5": { file: "cells-r5.sop.parquet" }, "4": { file: "cells-r4.sop.parquet" } },
    files: [{ path: "sa2.sop.parquet", bytes: 10 }],
  }, "http://h/data/");
  assert.equal(r.release, "ed4-pattern-1");
  assert.deepEqual(r.layers.map((l) => l.id), ["sa2", "mb"]);
  assert.equal(r.byId("sa2")!.features, 2552);
  assert.equal(r.byId("sa2")!.bytes, 10);
  assert.deepEqual(r.byId("mb")!.overviews.map((o) => o.res), [5, 6]);
  assert.equal(r.byId("mb")!.overviews[0].url, "http://h/data/cells-mb-r5.sop.parquet");
  assert.deepEqual(r.cells.map((c) => c.res), [4, 5]);
});

test("cell resolution for a view", () => {
  assert.ok(Math.abs(cellEdgeMetres(5) - 37942) < 1);
  assert.equal(cellResForView(4000, [4, 5, 6, 7, 8]), 5);
  assert.equal(cellResForView(10, [4, 5, 6, 7, 8]), 8);
  assert.equal(cellResForView(1e6, [5, 6]), 5);
});

test("lucene text", () => {
  assert.equal(luceneText(""), "*");
  assert.equal(luceneText("wagga east"), "wagga AND east*");
  assert.equal(luceneText("a/b"), "a\\/b*");
});

test("feature rows fold into one feature", () => {
  const f0 = "https://example.org/asgs/ed4/sa2/101021007", P = "https://example.org/pattern#";
  const rows = [
    { f: f0, p: "http://purl.org/dc/terms/identifier", value: "101021007" },
    { f: f0, p: "http://www.w3.org/2000/01/rdf-schema#label", value: "Braidwood" },
    { f: f0, p: `${P}layer`, value: "sa2" },
    { f: f0, p: "https://example.org/asgs/def#areaAlbersSqKm", value: "3418.3" },
    { f: f0, p: `${P}minLon`, value: "149.4" }, { f: f0, p: `${P}minLat`, value: "-36" },
    { f: f0, p: `${P}maxLon`, value: "150" }, { f: f0, p: `${P}maxLat`, value: "-35" },
    { f: f0, p: "http://www.w3.org/2004/02/skos/core#broaderTransitive", value: "https://example.org/asgs/ed4/sa4/101", layer: "sa4" },
    { f: f0, p: "http://www.w3.org/2004/02/skos/core#broaderTransitive", value: "https://example.org/asgs/ed4/ste/1", layer: "ste" },
    { kind: "source", key: "abc123", value: "urn:x", label: "https://abs.gov.au/x.zip" },
    { kind: "decision", key: "", value: "urn:pm:d", label: "Hilbert fids" },
  ];
  const f = featureFromRows(rows, "sa2", 7);
  assert.equal(f.label, "Braidwood");
  assert.equal(f.iri, f0);
  assert.deepEqual(f.bbox, { xmin: 149.4, ymin: -36, xmax: 150, ymax: -35 });
  assert.deepEqual(f.ancestors.map((a) => a.level), ["ste", "sa4"]);
  assert.equal(f.ancestors[1].code, "101");
  assert.equal(f.provenance.length, 2);
  assert.ok(f.attributes.some(([k]) => k === "Area"));
});
