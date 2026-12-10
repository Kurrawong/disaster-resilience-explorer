import { test } from "node:test";
import assert from "node:assert/strict";
import { IdSet } from "../src/id-set.ts";
import { rowRanges } from "../src/download.ts";

test("rowRanges reads each row group that holds a hit once, cut to its first and last hit", () => {
  const groups = [1000, 1000, 552];
  assert.deepEqual(rowRanges(groups, IdSet.fromFids([1763, 1764])), [[1763, 1765]]);
  assert.deepEqual(rowRanges(groups, IdSet.fromFids([5, 900, 1500, 2551])), [[5, 901], [1500, 1501], [2551, 2552]]);
  assert.deepEqual(rowRanges(groups, IdSet.fromRuns([990, 1010])), [[990, 1000], [1000, 1011]]);
  assert.deepEqual(rowRanges(groups, IdSet.fromRuns([0, 2551])), [[0, 1000], [1000, 2000], [2000, 2552]]);
  assert.deepEqual(rowRanges(groups, IdSet.fromFids([3000])), []);
});
