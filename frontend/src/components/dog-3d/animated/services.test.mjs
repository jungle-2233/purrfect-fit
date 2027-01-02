// 서비스 장면을 보고 난 뒤에도 먹이 주기가 그대로인지, 병원 장면에서 다문 입이 풀리는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { readDog } from "../clothes/test-dogs.mjs";
import { breedOf } from "./dog-file.js";
import { createMeal } from "./meal.js";
import { Motion } from "./motion.js";
import { createPlay } from "./play.js";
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
  const dog = { motion, feetZ: 0, skin: { pos: a.sPos, bone: a.sBone }, shell: () => a.sPos, touch: () => null, press() {} };
  const meal = createMeal({ scene, motion: () => motion, mouth: () => new THREE.Vector3(), onHearts() {} });
  const services = createServices({ scene, getDog: () => dog, floor: { tint() {} } });
  motion.extra = (P, dt) => { meal.pose(P, dt); services.pose(P, dt); };
  const run = (seconds, look = () => {}) => {
    for (let t = 0; t < seconds; t += FRAME) { motion.update(FRAME); meal.update(FRAME); services.update(FRAME); look(); }
  };
  return { motion, dog, meal, services, scene, run };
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

test("산책할 때 둘레의 풍경은 땅을 디딘 발과 같은 빠르기로 뒤로 지나간다", () => {
  const { motion, services, scene, dog } = stage();
  // 화면과 똑같이 play.js를 거친다. play.js는 장면마다 마지막에 발을 모으므로, 장면만 따로 돌리면 제대로 걷는지 알 수 없다
  const element = { addEventListener() {}, removeEventListener() {} };
  const play = createPlay({ scene, camera: new THREE.PerspectiveCamera(), controls: {}, element, getDog: () => dog, redraw() {} });
  play.attach();
  const run = (seconds, look = () => {}) => { for (let t = 0; t < seconds; t += FRAME) { motion.update(FRAME); play.update(FRAME); look(); } };
  services.setRadius(0.35);
  play.showService(() => services, "walk");
  run(2);
  const things = scene.children.find((one) => one.children.length > 5).children, foot = motion.names.indexOf("fpawL"), at = new THREE.Vector3();
  const paw = () => at.copy(motion.rest.fpawL).applyMatrix4(new THREE.Matrix4().fromArray([...motion.now.slice(foot * 12, foot * 12 + 12), 0, 0, 0, 1]).transpose()).clone();
  let was = null, slid = 0, steps = 0;
  run(2, () => {
    const now = { paw: paw(), z: things.map((one) => one.position.z) };
    if (was && now.paw.y < motion.rest.fpawL.y + 0.0005 && was.paw.y < motion.rest.fpawL.y + 0.0005) {
      const moved = now.z.map((z, i) => z - was.z[i]).filter((d) => d < 0); // 끝까지 간 것은 앞으로 돌아온다
      assert.ok(moved.length >= things.length - 2);
      slid += now.paw.z - was.paw.z - moved[0];
      steps++;
    }
    was = now;
  });
  assert.ok(motion.pace * motion.glided > 0.15, `1초에 ${(motion.pace * motion.glided).toFixed(3)}m만 걷는다`);
  assert.ok(steps > 30, `디딘 장면이 ${steps}번뿐이다`);
  assert.ok(Math.abs(slid / steps) < 0.0006, `한 장면에 ${((slid / steps) * 1000).toFixed(2)}mm씩 미끄러진다`);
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
