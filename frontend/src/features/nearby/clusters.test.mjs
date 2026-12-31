import test from "node:test";
import assert from "node:assert/strict";
import { clusterPixels } from "./clusters.ts";

test("zoom separates groups and keeps every original list index", () => {
  const at = (scale) => [0, 20, 160].map(x => ({ x: x * scale, y: 0 }));
  for (const scale of [1, 4, 1]) {
    const groups = clusterPixels(at(scale), 60);
    assert.equal(groups.length, scale === 1 ? 2 : 3);
    assert.deepEqual(groups.flatMap(g => g.indices).sort(), [0, 1, 2]);
  }
});

test("overlapping points, empty results and a single location", () => {
  const point = { x: 2, y: 8 };
  assert.deepEqual(clusterPixels([], 60), []);
  assert.deepEqual(clusterPixels([point], 60)[0].indices, [0]);
  assert.deepEqual(clusterPixels([point, point], 60)[0].indices, [0, 1]);
});
