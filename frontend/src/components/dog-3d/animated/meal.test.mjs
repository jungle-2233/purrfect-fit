// 음식을 앞에 떨어뜨리면 숙여서 냄새를 맡고 먹는지, 못 먹는 것은 안 먹는지, 먹는 도중에 다른 음식을 눌러도 움직임이 끊기지 않는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { DOGS, readBody } from "../clothes/test-dogs.mjs";
import { breedOf } from "./dog-file.js";
import { FOOD_KINDS } from "./foods.js";
import { createMeal } from "./meal.js";
import { Motion } from "./motion.js";

const FRAME = 1 / 60;
const metas = {};
const metaOf = (id) => (metas[id] ??= readBody(id).dog.meta);
const MEAL = { kind: "jerky", tone: "beef" };

/** 강아지 하나와 먹는 기능. step()을 부르면 한 장면이 지나고, 뼈와 입의 자리를 모은다 */
function table(id) {
  const picture = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }; // 음식 그림자를 그리는 캔버스
  globalThis.document = { createElement: () => ({ getContext: () => picture }) };
  const meta = metaOf(id), motion = new Motion(meta.bones), lip = new THREE.Vector3(...breedOf(meta).mouth), scene = new THREE.Scene();
  motion.resize(meta.bones, 1, 1, breedOf(meta).mouth);
  const mouth = () => {
    const at = motion.names.indexOf("jaw") * 12, m = motion.now;
    return new THREE.Vector3(...[0, 4, 8].map((row) => m[at + row] * lip.x + m[at + row + 1] * lip.y + m[at + row + 2] * lip.z + m[at + row + 3]));
  };
  let hearts = 0;
  const meal = createMeal({ scene, motion: () => motion, mouth, onHearts: (n) => (hearts += n) });
  motion.extra = (P, dt) => meal.pose(P, dt);
  const seen = [];
  const step = () => {
    motion.update(FRAME);
    meal.update(FRAME);
    seen.push([...mouth().toArray(), ...["head", "neck1", "spine", "fpawL", "hpawR"].flatMap((n) => [3, 7, 11].map((k) => motion.now[motion.names.indexOf(n) * 12 + k]))]);
  };
  const run = (seconds) => { for (let t = 0; t < seconds; t += FRAME) step(); };
  run(0.5);
  return { motion, meal, mouth, scene, seen, run, step, hearts: () => hearts };
}

/** 한 장면 사이에 빠르기가 가장 크게 바뀐 정도(m/s) */
function jerk(seen) {
  let most = 0;
  for (let i = 2; i < seen.length; i++) seen[i].forEach((v, k) => (most = Math.max(most, Math.abs(v - 2 * seen[i - 1][k] + seen[i - 2][k]) / FRAME)));
  return most;
}

test("먹어도 되는 음식은 어느 강아지든 입이 닿게 숙여서 5초 안에 다 먹는다", async () => {
  for (const id of ["curly-white", ...DOGS]) {
    const { meal, mouth, scene, run, step, hearts } = table(id), stood = mouth().y;
    let ate = false, lowest = 9;
    meal.serve(MEAL, "sniff").then(() => (ate = true));
    const food = scene.children[0];
    assert.ok(food.position.z < 0.36, `${id}: 음식이 받침 끝에 놓인다`);
    for (let t = 0; meal.isOn; t += FRAME) {
      step();
      assert.ok(t < 5, `${id}: 너무 오래 먹는다`);
      if (t > 1.6 && t < 2.9) lowest = Math.min(lowest, mouth().y);
    }
    await null;
    assert.ok(ate && hearts() > 0);
    assert.ok(lowest < 0.045 && lowest > 0, `${id}: 입이 바닥에서 ${(lowest * 1000).toFixed(0)}mm`);
    assert.ok(food.children.slice(0, 3).every((piece) => !piece.visible), `${id}: 음식이 남았다`);
    run(2.5);
    assert.ok(Math.abs(mouth().y - stood) < 0.02, `${id}: 다 먹고도 고개를 안 들었다`);
    assert.equal(scene.children.length, 0);
  }
});

test("고개를 돌리거나 갸웃하는 음식은 냄새만 맡고 안 먹는다", () => {
  for (const reaction of ["refuse", "puzzled"]) {
    const { meal, scene, step, hearts } = table("curly-white");
    meal.serve(MEAL, reaction);
    const food = scene.children[0];
    for (let t = 0; meal.isOn; t += FRAME) {
      step();
      assert.ok(t < 5);
      assert.ok(food.children[0].visible, reaction);
    }
    assert.equal(hearts(), 0);
  }
});

test("먹는 도중에 언제 다른 음식을 누르거나 그만둬도 움직임이 끊기지 않는다", () => {
  for (const id of ["curly-white", "shiba"]) {
    const once = table(id);
    once.meal.serve(MEAL, "sniff");
    once.run(5.5);
    const smooth = jerk(once.seen);
    for (const first of ["sniff", "refuse", "puzzled"]) for (let at = 0.1; at < 4; at += 0.55) for (const next of ["sniff", "refuse", null]) {
      const { meal, scene, seen, run } = table(id);
      let stopped = 0;
      meal.serve(MEAL, first).then(() => stopped++);
      run(at);
      if (next) meal.serve({ kind: "bowl", tone: "chicken" }, next); else meal.stop();
      run(0.3);
      assert.equal(scene.children.length, next ? 1 : 0, "먼저 음식은 치운다");
      run(1.2);
      const rough = jerk(seen);
      assert.ok(rough < smooth * 1.6, `${id}: ${first} ${at.toFixed(2)}초 뒤 ${next}에서 ${rough.toFixed(3)} (한 번에 먹을 때 ${smooth.toFixed(3)})`);
    }
  }
});

test("하품하거나 긁던 중에 음식을 눌러도 하던 몸짓이 서서히 풀린다", () => {
  for (const act of ["yawn", "shake", "scratch", "joy", "puzzled"]) for (const at of [0.4, 0.9, 1.5]) {
    const { motion, meal, seen, run } = table("curly-white"), alone = table("curly-white");
    motion.play(act); alone.motion.play(act);
    run(at); alone.run(at + 1.5);
    meal.serve(MEAL, "sniff");
    run(1.5);
    assert.equal(motion.acting, null);
    assert.ok(jerk(seen) < Math.max(jerk(alone.seen), 0.7) * 1.6, `${act} ${at}초: ${jerk(seen).toFixed(2)} (혼자 할 때 ${jerk(alone.seen).toFixed(2)})`);
  }
});

test("음식 종류마다 조각이 받침 위에 놓인다", () => {
  for (const kind of FOOD_KINDS) {
    const { meal, scene, run } = table("curly-white");
    meal.serve({ kind, tone: "salmon" }, "sniff");
    run(1.3);
    const food = scene.children[0];
    food.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const piece of food.children) if (piece.geometry?.type !== "PlaneGeometry") box.expandByObject(piece, true);
    assert.ok(box.min.y > -0.004 && box.min.y < 0.006, `${kind}: 바닥에서 ${(box.min.y * 1000).toFixed(1)}mm`);
    assert.ok(box.max.y < 0.055 && box.max.x - box.min.x < 0.17, `${kind}: ${box.max.y} ${box.max.x - box.min.x}`);
  }
});
