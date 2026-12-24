// 실행: node --test src/features/size-check/fit.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { closestSize, describeMisfit, judge, slackOf } from "./fit.ts";

const S = { name: "S", neckCm: 23, chestCm: 35, backCm: 28 };
const M = { name: "M", neckCm: 26, chestCm: 41, backCm: 31 };
const L = { name: "L", neckCm: 28, chestCm: 46, backCm: 34 };
const sizes = [S, M, L];
const kong = { neckCm: 24, chestCm: 38, backCm: 30 };

test("맞는 가장 작은 사이즈를 고른다", () => {
  assert.deepEqual(judge(sizes, kong), { status: "fit", size: M });
  assert.equal(describeMisfit(S, kong), "S 사이즈는 가슴이 3cm 작아서 끼어요");
});

test("강아지 치수를 하나라도 모르면 '맞음'이 나오지 않는다", () => {
  for (const key of ["neckCm", "chestCm", "backCm"]) {
    assert.deepEqual(judge(sizes, { ...kong, [key]: null }), { status: "unknownDog", missing: [key] });
  }
});

test("옷 치수가 없으면 강아지 치수를 묻지 않고 '모름'이다", () => {
  const nothing = { neckCm: null, chestCm: null, backCm: null };
  assert.equal(judge([], nothing).status, "unknownProduct");
  assert.deepEqual(judge([{ ...M, chestCm: null }], kong), { status: "unknownProduct", missing: ["chestCm"] });
  assert.equal(judge([S, { ...M, backCm: null }], kong).status, "unknownProduct");
});

test("맞는 사이즈가 없으면 추천하지 않고 가장 가까운 사이즈를 알려 준다", () => {
  assert.deepEqual(judge(sizes, { neckCm: 40, chestCm: 60, backCm: 50 }), { status: "unfit", closest: L });
  const tiny = { neckCm: 15, chestCm: 20, backCm: 18 };
  assert.deepEqual(judge(sizes, tiny), { status: "unfit", closest: S });
  assert.equal(describeMisfit(S, tiny), "S 사이즈는 가슴 여유가 15cm라 헐렁해요");
});

test("아는 치수만으로 비교하고, 소수점 오차를 남기지 않는다", () => {
  assert.equal(closestSize(sizes, { ...kong, chestCm: null }), M);
  assert.equal(closestSize(sizes, { neckCm: null, chestCm: null, backCm: null }), null);
  assert.equal(slackOf(M, { ...kong, chestCm: 38.4 }, "chestCm"), 2.6);
});
