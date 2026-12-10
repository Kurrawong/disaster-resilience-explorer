import { test } from "node:test";
import assert from "node:assert/strict";
import { centreIri, lonLat, nearest, scenarioIri, scenarioOf, sitrepIri } from "../src/situation.ts";

const area = "https://example.org/asgs/study/area/ace34cfca969abf2371cf0af09897ab7";

test("lonLat swaps the axes of a GDA2020 point, which Jena writes latitude first", () => {
  assert.deepEqual(lonLat("<http://www.opengis.net/def/crs/EPSG/0/7844> POINT(-17.5 146.0)"), [146, -17.5]);
  assert.deepEqual(lonLat("POINT(146.0 -17.5)"), [146, -17.5]);
  assert.equal(lonLat("LINESTRING(0 0, 1 1)"), null);
});

test("nearest gives each point the index of its closest centre", () => {
  const innisfail: [number, number] = [146.031, -17.524], cardwell: [number, number] = [146.026, -18.264];
  assert.deepEqual(nearest([[146.0, -17.6], [146.0, -18.2], [146.03, -17.85]], [innisfail, cardwell]), [0, 1, 0]);
  assert.deepEqual(nearest([[146, -17]], []), [-1]);
});

test("sitrep, centre and scenario IRIs match the demo sitreps file", () => {
  assert.equal(sitrepIri(area, "2011-02-02T08:00:00+10:00"), `${area}/sitrep/20110201T2200Z`);
  assert.equal(centreIri(area, "Mission Beach (hall)"), `${area}/centre/mission-beach-hall`);
  const s = scenarioIri("yasi-2011", "bruce-murray-kennedy");
  assert.equal(s, "https://example.org/asgs/travel/yasi-2011/scenario/bruce-murray-kennedy");
  assert.deepEqual(scenarioOf(s), { stem: "yasi-2011", id: "bruce-murray-kennedy" });
});
