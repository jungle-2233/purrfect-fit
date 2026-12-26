import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLook, lookUniforms } from "./look.js";

const BROWN = "#8a5a2b";
const WHITE = "#ebe4d8";
const TONES = { pale: [0.9, 0.8, 0.7], deep: [0.5, 0.25, 0.1] };

function makeLook(extra = {}, colors = {}) {
  return { version: 2, colors: { base: BROWN, legs: "#6b4420", head: BROWN, white: WHITE, ...colors }, ...extra };
}
/** 셰이더에 들어가는 색 값 전부 */
function painted(look, tones = null) {
  const U = lookUniforms();
  applyLook(U, look, null, tones);
  return { parts: U.uTint.value.map((v) => v.toArray()), white: U.uWhite.value.toArray() };
}
const onlyBase = (hex) => painted({ version: 2, colors: { base: hex } });

test("한 색 3D: 흰 털이 더 넓으면 온몸이 흰 털 색이고 갈색 부위 색은 쓰지 않는다", () => {
  assert.deepEqual(painted(makeLook({ whiteShare: 0.7 })).parts, onlyBase(WHITE).parts);
});

test("한 색 3D: 색 있는 털이 더 넓거나 반반이면 색 있는 털의 색을 쓴다", () => {
  const before = painted(makeLook());
  assert.deepEqual(before.parts[0], onlyBase(BROWN).parts[0]);
  for (const whiteShare of [0.2, 0.5]) assert.deepEqual(painted(makeLook({ whiteShare })), before);
});

test("한 색 3D: 흰 털이 더 넓은데 그 색을 못 읽었으면 3D의 원래 색을 둔다", () => {
  const { parts } = painted(makeLook({ whiteShare: 0.7 }, { white: null }));
  assert.ok(parts.every((part) => part[3] === 0));
});

test("한 색 3D: 비율을 모르면(예전에 만든 값) 색 있는 털의 색을 쓴다", () => {
  const { parts } = painted(makeLook());
  assert.deepEqual(parts.map((part) => part[3]), [1, 0, 0, 0, 1, 1, 0, 0, 0]);
  assert.deepEqual(painted(makeLook({ whiteShare: null })), painted(makeLook()));
});

test("두 색 3D: 비율이 얼마든 색 있는 털과 흰 털을 따로 칠한다", () => {
  const before = painted(makeLook(), TONES);
  assert.deepEqual(before.parts.map((part) => part[3]), [1, 0, 0, 0, 1, 1, 0, 0, 0]);
  assert.equal(before.white[3], 1);
  for (const whiteShare of [null, 0.2, 0.7]) assert.deepEqual(painted(makeLook({ whiteShare }), TONES), before);
});
