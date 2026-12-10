import { test } from "node:test";
import assert from "node:assert/strict";
import { bubblePlacement, tourKey } from "../src/tour.ts";
import { OVERVIEW, TUTORIALS } from "../src/tutorials.ts";

test("a card goes on the step's side when it fits, else towards the middle, else centred", () => {
  const el = { x: 100, y: 100, w: 50, h: 20 };
  assert.equal(bubblePlacement(el, 1000, 800, 300, 120, "bottom").side, "bottom");
  assert.equal(bubblePlacement(el, 1000, 800, 300, 120).side, "right");
  assert.equal(bubblePlacement({ x: 900, y: 100, w: 50, h: 20 }, 1000, 800, 300, 120).side, "left");
  assert.equal(bubblePlacement(null, 1000, 800, 300, 120).side, "center");
  assert.equal(bubblePlacement({ x: 0, y: 0, w: 1000, h: 800 }, 1000, 800, 300, 120).side, "center");
});

test("a changed tour gets a new seen key", () => {
  const a = [{ title: "A", text: "a" }];
  assert.equal(tourKey("x", a), tourKey("x", [{ title: "A", text: "a" }]));
  assert.notEqual(tourKey("x", a), tourKey("x", [{ title: "A", text: "b" }]));
});

test("tutorials have unique ids and a few steps each", () => {
  const ids = TUTORIALS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[0], "hazard");
  for (const t of [...TUTORIALS, { id: "overview", steps: OVERVIEW }]) assert.ok(t.steps.length >= 2 && t.steps.length <= 6, t.id);
});
