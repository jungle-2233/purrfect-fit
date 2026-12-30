// 달려가서 제자리에 서는지, 달릴 때와 쓰다듬을 때 떨거나 미끄러지지 않는지를 뼈의 자리로 잰다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { readBody } from "../clothes/test-dogs.mjs";
import { Motion } from "./motion.js";
import { createPetting } from "./petting.js";
import { createRunner } from "./running.js";

const FRAME = 1 / 60;
const PAWS = ["fpawL", "fpawR", "hpawL", "hpawR"];
const makeMotion = () => new Motion(readBody("shiba").dog.meta.bones);

/** 뼈가 지금 있는 자리 */
function placeOf(motion, name) {
  const at = motion.names.indexOf(name) * 12, { x, y, z } = motion.rest[name], m = motion.now;
  return new THREE.Vector3(...[0, 4, 8].map((row) => m[at + row] * x + m[at + row + 1] * y + m[at + row + 2] * z + m[at + row + 3]));
}

/** 1초에 4번보다 빠르게 되돌아가는 움직임의 크기(mm) */
function roughness(path) {
  const HALF = 7, at = (i) => path[THREE.MathUtils.clamp(i, 0, path.length - 1)];
  let sum = 0, count = 0;
  for (let i = HALF; i < path.length - HALF; i++) {
    const middle = new THREE.Vector3();
    for (let j = -HALF; j <= HALF; j++) middle.add(at(i + j));
    sum += middle.divideScalar(HALF * 2 + 1).distanceToSquared(path[i]);
    count++;
  }
  return Math.sqrt(sum / count) * 1000;
}

test("앞이든 뒤든 옆이든 달려가서 그 자리에 선다", () => {
  for (const [x, z] of [[0, 1.6], [0, -1.6], [0.9, 0.2], [0.2, 0]]) {
    const motion = makeMotion(), { go, settle } = createRunner(() => motion);
    let isThere = false, seconds = 0;
    motion.roams = true;
    motion.extra = (P, dt) => {
      isThere ||= go(x, z, dt, { fast: true, stop: 0.02 });
      settle();
    };
    for (; seconds < 5 && !(isThere && motion.walk === 0); seconds += FRAME) motion.update(FRAME);
    assert.ok(isThere, `(${x}, ${z})에 다 와야 한다`);
    assert.ok(Math.hypot(motion.at.x - x, motion.at.z - z) < 0.03);
    assert.ok(seconds < 3.5, `${seconds.toFixed(1)}초`);
  }
});

test("달리는 동안 땅에 닿은 발은 미끄러지지 않는다", () => {
  const motion = makeMotion(), { go, settle } = createRunner(() => motion);
  motion.roams = true;
  motion.dash = 1;
  motion.extra = (P, dt) => {
    go(0, 9, dt, { fast: true });
    settle();
  };
  for (let i = 0; i < 90; i++) motion.update(FRAME);
  let before = PAWS.map((name) => placeOf(motion, name)), planted = 0;
  for (let i = 0; i < 60; i++) {
    motion.update(FRAME);
    const now = PAWS.map((name) => placeOf(motion, name));
    PAWS.forEach((name, n) => {
      const isDown = [now[n], before[n]].every((at) => at.y < motion.rest[name].y + 0.001);
      if (!isDown) return;
      planted++;
      assert.ok(now[n].distanceTo(before[n]) / FRAME < 0.35, `${name}이 1초에 ${(now[n].distanceTo(before[n]) / FRAME).toFixed(2)}m씩 미끄러진다`);
    });
    before = now;
  }
  assert.ok(planted > 20);
});

test("손을 아무리 빨리 문질러도 몸이 떨리지 않는다", () => {
  for (const [bone, x] of [["head", 0.03], ["chest", 0.07], ["pelvis", 0.05]]) {
    const motion = makeMotion(), petting = createPetting(), path = [];
    const rest = motion.rest[bone].clone().add(new THREE.Vector3(x, 0, 0));
    motion.extra = (P, dt) => petting.pose(P, dt, motion.time);
    for (let i = 0; i < 240; i++) {
      const hand = rest.clone().add(new THREE.Vector3(0, 0, Math.sin(i * FRAME * Math.PI * 2 * 5) * 0.05));
      petting.feel({ bone, rest, at: hand, normal: new THREE.Vector3(1, 0, 0) }, hand, FRAME, 1);
      motion.update(FRAME);
      path.push(placeOf(motion, "head"));
    }
    assert.equal(petting.glad, 1);
    assert.ok(roughness(path) < 3, `${bone}: ${roughness(path).toFixed(1)}mm`);
  }
});
