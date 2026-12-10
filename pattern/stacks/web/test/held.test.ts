import { test } from "node:test";
import assert from "node:assert/strict";
import { contains, fidSig, padBox, READ_PAD } from "../src/maplibre/held.ts";

const view = { xmin: 149, ymin: -35.3, xmax: 149.2, ymax: -35.1 };

test("a pan of less than the pad stays inside the padded box", () => {
  const read = padBox(view, READ_PAD);
  const pan = { ...view, xmin: view.xmin + 0.04, xmax: view.xmax + 0.04 };
  assert.ok(contains(read, pan));
  const far = { ...view, xmin: view.xmin + 0.06, xmax: view.xmax + 0.06 };
  assert.ok(!contains(read, far));
});

test("the padded box stays on the globe", () => {
  const b = padBox({ xmin: -179, ymin: -89, xmax: 179, ymax: 89 }, 0.5);
  assert.deepEqual(b, { xmin: -180, ymin: -90, xmax: 180, ymax: 90 });
});

test("fidSig is equal for the same ids and differs for another set or order", () => {
  const f = (ids: number[]) => ids.map((id) => ({ id }));
  assert.equal(fidSig(f([1, 2, 3])), fidSig(f([1, 2, 3])));
  assert.notEqual(fidSig(f([1, 2, 3])), fidSig(f([1, 2, 4])));
  assert.notEqual(fidSig(f([1, 2, 3])), fidSig(f([1, 2])));
  assert.notEqual(fidSig(f([1, 2, 3])), fidSig(f([3, 2, 1])));
  assert.equal(fidSig([]), "0:811c9dc5");
});
