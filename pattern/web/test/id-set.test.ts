import { test } from "node:test";
import assert from "node:assert/strict";
import { IdSet } from "../src/id-set.ts";

test("fids become merged runs", () => {
  const s = IdSet.fromFids([5, 3, 4, 10, 10, 12, 11, 1]);
  assert.deepEqual([...s.runs], [1, 1, 3, 5, 10, 12]);
  assert.equal(s.size, 7);
  assert.equal(s.runCount, 3);
  for (const f of [1, 3, 4, 5, 10, 11, 12]) assert.ok(s.has(f));
  for (const f of [0, 2, 6, 9, 13]) assert.ok(!s.has(f));
});

test("TSV with header, plain and run rows", () => {
  assert.deepEqual([...IdSet.fromTsv("?fid\n7\n8\n9\n20\n").runs], [7, 9, 20, 20]);
  assert.deepEqual([...IdSet.fromTsv("7\n8\n").runs], [7, 8]);
  assert.deepEqual([...IdSet.fromTsv("start\tend\n1\t4\n3\t9\n").runs], [1, 9]);
  assert.deepEqual([...IdSet.fromTsv("layer\tfid\nsa2\t4\nsa2\t5\n").runs], [4, 5]);
  assert.deepEqual([...IdSet.fromTsv("1-4\n6\n").runs], [1, 4, 6, 6]);
});

test("where clauses", () => {
  const s = IdSet.fromFids([1, 2, 3, 4, 7, 9, 10]);
  assert.deepEqual(s.toWhere("fid"), ["(fid >= 1 AND fid <= 4) OR fid IN (7,9,10)"]);
  assert.deepEqual(IdSet.empty().toWhere("fid"), ["1=0"]);
  assert.equal(IdSet.fromFids([1, 3, 5, 7, 9, 11]).toWhere("fid", 1).length, 1);
  const many = IdSet.fromRuns([0, 5, 10, 15, 20, 25]);
  assert.deepEqual(many.toWhere("fid", 2).length, 2);
});

test("flat IN list", () => {
  assert.equal(IdSet.fromRuns([1, 3, 7, 7]).toInList("fid"), "fid IN (1,2,3,7)");
  assert.equal(IdSet.empty().toInList("fid"), "1=0");
});
