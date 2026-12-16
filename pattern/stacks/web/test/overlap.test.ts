import { test } from "node:test";
import assert from "node:assert/strict";
import { areaShare, bySa2, insideTag, parseShares, sa2Of, type Poly } from "../src/overlap.ts";

const box = (x0: number, y0: number, x1: number, y1: number): Poly => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];

test("areaShare gives the share of a region's area inside the drawn area", () => {
  // Near the equator cos(latitude) is about 1, so the shares are those of the plane.
  assert.ok(Math.abs(areaShare([box(0, 0, 1, 1)], [box(0.5, -1, 2, 2)]) - 0.5) < 0.005);
  assert.equal(areaShare([box(0, 0, 1, 1)], [box(-1, -1, 2, 2)]), 1);
  assert.equal(areaShare([box(0, 0, 1, 1)], [box(3, 3, 4, 4)]), 0);
});

test("areaShare leaves out a region's holes and counts every part of a multipolygon", () => {
  const holed: Poly = [box(0, 0, 2, 2)[0], box(0.5, 0.5, 1.5, 1.5)[0]];
  // The hole is a quarter of the outer ring; the drawn area covers the hole only.
  assert.ok(areaShare([holed], [box(0.5, 0.5, 1.5, 1.5)]) < 0.01);
  assert.ok(Math.abs(areaShare([box(0, 0, 1, 1), box(2, 0, 3, 1)], [box(1.5, -1, 4, 2)]) - 0.5) < 0.005);
});

test("areaShare weights each line by cos(latitude)", () => {
  // A region from 0 to 60 degrees south, cut at 30: the part nearer the equator is larger on the ground.
  const s = areaShare([box(0, -60, 1, 0)], [box(-1, -30, 2, 1)]);
  assert.ok(s > 0.55 && s < 0.6, String(s));
});

test("insideTag names the three cases", () => {
  assert.equal(insideTag(1), "inside area");
  assert.equal(insideTag(0), "outside area");
  assert.equal(insideTag(0.62), "partly inside area (62%)");
  assert.equal(insideTag(0.001 + 0.005), "partly inside area (1%)");
  assert.equal(insideTag(null), null);
});

test("parseShares and bySa2 read area-weights' rows and sum them by Ed3 SA2", () => {
  const S = "https://example.org/asgs/study/def#", D = "<http://www.w3.org/2001/XMLSchema#decimal>";
  const a = "https://example.org/asgs/study/area/x";
  const row = (code: string, share: number, persons: number) => [
    `<${a}/sa1/${code}> <${S}region> <https://example.org/asgs/ed3/sa1/${code}> .`,
    `<${a}/sa1/${code}> <${S}share> "${share}"^^${D} .`,
    `<${a}/sa1/${code}> <${S}meshBlockPersons> "${persons}"^^${D} .`,
  ].join("\n");
  const nt = [row("30601111101", 1, 300), row("30601111102", 0.5, 200), row("30602222201", 0.1, 100)].join("\n");
  const rows = parseShares(nt);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].low, 0.5);
  assert.equal(sa2Of("https://example.org/asgs/ed3/sa1/30601111101"), "https://example.org/asgs/ed3/sa2/306011111");
  assert.deepEqual(bySa2(rows), [
    { sa2: "https://example.org/asgs/ed3/sa2/306011111", persons: 500, inside: 400 },
    { sa2: "https://example.org/asgs/ed3/sa2/306022222", persons: 100, inside: 10 },
  ]);
});
