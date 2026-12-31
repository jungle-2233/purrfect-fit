// 실행: node --test src/features/walk/tagLayout.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { createTagLayout } from "./tagLayout.ts";

const SCREEN = { width: 1000, height: 600 };
const tag = (id, x, y, far = 3, isBehind = false) => ({ place: { id, x, y, far, isBehind }, width: 100, height: 40 });
const settle = (tags) => {
  const layOut = createTagLayout();
  let spots;
  for (let i = 0; i < 90; i++) spots = layOut(tags, SCREEN);
  return Object.fromEntries([...spots].map(([id, { x, y }]) => [id ?? "me", [Math.round(x), Math.round(y)]]));
};

test("머리 위 가운데에 둔다", () => {
  assert.deepEqual(settle([tag(null, 0.5, 0.5)]).me, [450, 260]);
});

test("화면 밖의 강아지는 가까운 가장자리에, 카메라 뒤의 강아지는 돌아볼 쪽 가장자리에 둔다", () => {
  const { left, behind } = settle([tag("left", -0.4, 0.5), tag("behind", 0.2, 3, 5, true)]);
  assert.equal(left[0], 8);
  assert.equal(behind[0], 892); // 뒤에 있으면 왼쪽과 오른쪽이 뒤집혀 나온다
  assert.ok(behind[1] > 84 && behind[1] < 560);
});

test("겹치면 내 이름표는 그대로 두고 먼 강아지의 이름표가 위로 비킨다", () => {
  const { me, near, away } = settle([tag("away", 0.5, 0.5, 9), tag("near", 0.52, 0.5, 2), tag(null, 0.5, 0.5, 4)]);
  assert.deepEqual(me, [450, 260]);
  assert.equal(near[1], 216);
  assert.equal(away[1], 172);
});

test("비켜 줄 때 갑자기 튀지 않는다", () => {
  const layOut = createTagLayout();
  layOut([tag(null, 0.5, 0.5), tag("mate", 0.8, 0.5)], SCREEN);
  const { y } = layOut([tag(null, 0.5, 0.5), tag("mate", 0.55, 0.5)], SCREEN).get("mate");
  assert.ok(y < 260 && y > 245);
});
