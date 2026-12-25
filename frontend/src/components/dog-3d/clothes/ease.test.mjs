import assert from "node:assert/strict";
import test from "node:test";
import { pressBy } from "./ease.js";
import { spareCloth } from "./loose.js";
import { checkHems } from "./test-dogs.mjs";

test("여유가 0~5cm면 조이지 않고, 모자랄수록 더 조인다", () => {
  const chest = 0.38;
  for (const ease of [0, 0.02, 0.05]) assert.equal(pressBy(ease, chest).tight, 0);
  const small = [-0.01, -0.03, -0.06].map((ease) => pressBy(ease, chest));
  for (let i = 0; i < small.length; i++) {
    const before = i ? small[i - 1] : pressBy(0, chest);
    assert.ok(small[i].tight > before.tight);
    assert.ok(small[i].squash < before.squash);
  }
});

test("남는 천은 0에서부터 끊기지 않고 늘어난다", () => {
  const rows = (v) => new Float32Array(40).fill(v);
  const spare = (want) => spareCloth(rows(want), rows(0.42), 0.41)[20];
  assert.equal(spare(0.4), 0);
  assert.ok(Math.abs(spare(0.415) - 0.005) < 1e-6);
  assert.ok(Math.abs(spare(0.5) - 0.09) < 1e-6);
});

test("시바견: 옆 사이즈와 배 밑단이 끊기지 않고 이어진다", () => checkHems("shiba"));
