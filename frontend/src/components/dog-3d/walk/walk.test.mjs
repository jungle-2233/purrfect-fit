// 실행: node --test src/components/dog-3d/walk/walk.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { LEVELS } from "../animated/dog.js";
import { enough, strandsFor, widthFor } from "./strands.js";
import { headingOf } from "./view.js";
import { isClear, pushApart } from "./wander.js";
import { showOf } from "./weather.js";

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isNear = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9;

test("카메라가 어디에 있든 W는 카메라에서 멀어지는 쪽, D는 화면의 오른쪽이다", () => {
  for (const yaw of [0, 0.7, 2, -2.5]) {
    const away = Math.atan2(-Math.sin(yaw), -Math.cos(yaw)), right = Math.atan2(Math.cos(yaw), -Math.sin(yaw));
    assert.ok(isNear(headingOf(["KeyW"], yaw), away));
    assert.ok(isNear(headingOf(["ArrowDown"], yaw), away + Math.PI));
    assert.ok(isNear(headingOf(["KeyD"], yaw), right));
    assert.ok(isNear(headingOf(["ArrowLeft"], yaw), right + Math.PI));
  }
  assert.ok(isNear(headingOf(["KeyW", "KeyD"], 0), (3 * Math.PI) / 4)); // 비스듬히
  assert.equal(headingOf(["KeyA", "KeyD"], 1), null);
  assert.equal(headingOf([], 1), null);
});

test("겹친 강아지는 서로 밀려나고, 접속한 친구(weight 0)의 자리는 안 바뀐다", () => {
  const me = { at: { x: 0.05, z: 0, yaw: 0 }, size: 1, weight: 1 }, mate = { at: { x: 0, z: 0, yaw: 0 }, size: 1, weight: 0 };
  pushApart([me, mate]);
  assert.deepEqual(mate.at, { x: 0, z: 0, yaw: 0 });
  assert.ok(apart(me.at, mate.at) > 0.2);
  const before = { ...me.at };
  pushApart([me, mate]);
  assert.ok(apart(me.at, before) < 1e-6); // 떨어져 있으면 그대로다
});

test("다른 강아지와 너무 가까운 자리는 고르지 않는다", () => {
  assert.equal(isClear({ x: 0, z: 0 }, [{ x: 0.5, z: 0 }], 1), false);
  assert.equal(isClear({ x: 0, z: 0 }, [{ x: 0.5, z: 0 }], 0.5), true); // 작은 강아지는 더 가까이 선다
});

test("화면에 작게 보일수록 털을 덜 그리지만, 7만 올 밑으로는 이 기기가 느릴 때만 내려간다", () => {
  const best = LEVELS.length - 1;
  assert.equal(strandsFor(60, best, false), 70_000);
  assert.ok(strandsFor(240, best, false) >= 140_000);
  assert.equal(strandsFor(900, best, true), LEVELS[best].strands);
  assert.equal(widthFor(130, enough(130)), 1); // 넉넉하면 굵게 하지 않는다
  assert.ok(strandsFor(130, 0, false) < strandsFor(130, 0, true)); // 느리면 친구들의 털부터 줄인다
  assert.ok(widthFor(130, strandsFor(130, 0, false)) > 1);
});

test("날씨를 모르면 평소 들판이고, 비와 눈은 세기만큼 내리고, 밤에는 햇살이 없다", () => {
  assert.deepEqual(showOf(null), { look: "usual", fall: null, amount: 0 });
  assert.equal(showOf({ sky: "hail", strength: 1, isDay: true }).look, "usual"); // 서버가 새 값을 보내도 멈추지 않는다
  const [light, , heavy] = [1, 2, 3].map((strength) => showOf({ sky: "rain", strength, isDay: false }));
  assert.equal(light.fall, "rain");
  assert.ok(light.amount < heavy.amount);
  assert.equal(showOf({ sky: "clear", strength: 1, isDay: true }).look, "clear");
  assert.equal(showOf({ sky: "clear", strength: 1, isDay: false }).look, "usual");
});
