// 실행: node --test src/features/pet-agent/startSize.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { startSize } from "./startSize.ts";

const now = { isLoading: false, petId: "kong", recommendedSizeId: "m", stillFits: true };

test("추천 없이 들어오면 지금 판정의 추천 사이즈를 고른다", () => {
  assert.deepEqual(startSize(undefined, now), { sizeId: "m" });
  assert.deepEqual(startSize({ petId: "kong" }, now), { sizeId: "m" });
  assert.deepEqual(startSize(undefined, { ...now, recommendedSizeId: null }), { sizeId: null });
});

test("추천받은 사이즈가 지금도 맞으면 그 사이즈를 고른다", () => {
  assert.deepEqual(startSize({ petId: "kong", sizeId: "l" }, now), { sizeId: "l" });
});

test("추천을 믿을 수 없으면 고르지 않고 이유를 알린다", () => {
  for (const [recommendation, state, reason] of [
    [{ petId: "other", sizeId: "l" }, now, /반려견을 확인하지 못했어요/],
    [{ petId: "kong", sizeId: "l" }, { ...now, stillFits: false }, /지금도 맞는지/],
    [{ petId: "kong", sizeId: "l", needsCheck: true, checkAction: "등길이 확인" }, now, /등길이 확인/],
  ]) {
    const { sizeId, notice } = startSize(recommendation, state);
    assert.equal(sizeId, null);
    assert.match(notice, reason);
  }
});

test("판정을 기다리는 동안은 고르지도 알리지도 않는다", () => {
  assert.deepEqual(startSize({ petId: "kong", sizeId: "l" }, { ...now, isLoading: true }), { sizeId: null });
});
