// 서비스 장면을 보고 난 뒤에도 먹이 주기가 그대로인지, 병원 장면에서 다문 입이 풀리는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { readDog } from "../clothes/test-dogs.mjs";
import { breedOf } from "./dog-file.js";
import { createMeal } from "./meal.js";
import { Motion } from "./motion.js";
import { createServices } from "./services.js";

const FRAME = 1 / 60;
const { meta, a } = readDog("curly-white");

/** 강아지 하나와 먹기와 서비스 장면. play.js처럼 먹는 자세를 먼저 만들고 장면을 부른다 */
function stage() {
  const picture = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }; // 소품 그림자를 그리는 캔버스
  globalThis.document = { createElement: () => ({ getContext: () => picture }) };
  const motion = new Motion(meta.bones), scene = new THREE.Scene();
  motion.resize(meta.bones, 1, 1, breedOf(meta).mouth);
  motion.panting = true;
  const dog = { motion, feetZ: 0, skin: { pos: a.sPos, bone: a.sBone } };
  const meal = createMeal({ scene, motion: () => motion, mouth: () => new THREE.Vector3(), onHearts() {} });
  const services = createServices({ scene, getDog: () => dog, floor: { tint() {} } });
  motion.extra = (P, dt) => { meal.pose(P, dt); services.pose(P, dt); };
  const run = (seconds, look = () => {}) => {
    for (let t = 0; t < seconds; t += FRAME) { motion.update(FRAME); meal.update(FRAME); services.update(FRAME); look(); }
  };
  return { motion, meal, services, scene, run };
}

for (const name of ["walk", "vet", "hotel"]) {
  test(`${name} 장면을 본 뒤 먹여도 먹는 동안 헥헥거리지 않는다`, () => {
    const { motion, meal, services, scene, run } = stage();
    services.show(name);
    run(1.5);
    services.show(null);
    run(1);
    assert.equal(scene.children.length, 0, "소품이 남았다");
    meal.serve({ kind: "jerky", tone: "beef" }, "sniff");
    run(0.5);
    run(2, () => {
      assert.equal(motion.holding, true);
      assert.equal(motion.breathing, 0);
    });
  });
}

test("산책할 때 제자리에서 앞을 보고 걷고, 땅은 움직이지 않는다", () => {
  const { motion, services, run } = stage();
  services.show("walk");
  run(3, () => {
    assert.deepEqual([motion.at.x, motion.at.z, motion.at.yaw], [0, 0, 0]);
    assert.equal(motion.isGroundStill, true);
  });
  assert.equal(motion.walk, 1);
  services.show("vet");
  run(0.3);
  assert.equal(motion.isGroundStill, true, "걸음을 다 멈추기 전에는 땅의 무늬가 나오지 않는다");
  run(1);
  assert.deepEqual([motion.walk, motion.isGroundStill], [0, false]);
});

test("입을 다무는 장면이 끝나면, 먹인 적이 없어도 다시 헥헥거린다", () => {
  for (const name of ["vet", "hotel"]) for (const next of ["walk", null]) {
    const { motion, services, run } = stage();
    motion.extra = (P, dt) => services.pose(P, dt); // 먹는 기능은 처음 먹일 때 만든다
    services.show(name);
    run(1);
    assert.equal(motion.holding, true);
    services.show(next);
    run(1);
    assert.equal(motion.holding, false, `${name} 다음 ${next}`);
    assert.equal(motion.breathing, 1, `${name} 다음 ${next}`);
  }
});
