// 산책 장면의 둘레 풍경: 나무, 덤불, 풀, 꽃, 돌. 강아지는 제자리에서 걷고, 풍경이 디딘 발과 똑같은 빠르기로 뒤로 지나간다.
import * as THREE from "three";
import { step } from "./acts.js";
import { bundle, makeTree, mesh, paint, shadow } from "./service-props.js";

const ROOM = 0.93; // 받침 끝을 이만큼 남기고 지나간다
const EDGE = 0.24; // 받침 끝에서 이 거리(반지름의 배수)까지 자라나고 줄어든다
// [무엇, 옆 자리(받침 반지름의 배수), 줄에서의 자리(0~1), 크기]. 키 큰 것은 처음 보는 쪽에서 강아지 뒤가 되는 왼쪽(-)에만 둔다
const THINGS = [
  ["tree", -0.62, 0.02, 1.5], ["tree", -0.66, 0.35, 1.2], ["tree", -0.63, 0.68, 1.35],
  ["bush", -0.56, 0.19, 1.2], ["bush", -0.6, 0.52, 1],
  ["grass", -0.38, 0.12, 1], ["grass", -0.4, 0.62, 1.1], ["flower", -0.4, 0.42, 1], ["stone", -0.42, 0.9, 1],
  ["bush", 0.68, 0.1, 0.85], ["bush", 0.7, 0.6, 0.7],
  ["grass", 0.42, 0.2, 1.1], ["grass", 0.72, 0.38, 1.2], ["grass", 0.5, 0.86, 1], ["flower", 0.56, 0.34, 1.1], ["flower", 0.44, 0.68, 1], ["stone", 0.5, 0.52, 1.1],
];
const TALL = 0.44; // 가장 큰 나무의 키(m)

const group = (...parts) => new THREE.Group().add(...parts);

/** 나무의 그림자를 줄인다. 그대로 키우면 받침 밖까지 나간다 */
function tree() { const one = makeTree().group; one.children[0].scale.setScalar(0.5); return one; }

/** 종류마다 하나씩만 만들고 나머지는 같은 모양을 나눠 쓴다 */
function patterns() {
  const leaf = paint("#86ab68"), light = paint("#9cbe7c"), blade = paint("#7da35f"), petal = paint("#fff4e2"), heart = paint("#efb64c"), rock = paint("#c6c2b6");
  const ball = new THREE.SphereGeometry(1, 24, 16), cone = new THREE.ConeGeometry(0.0042, 1, 7).translate(0, 0.5, 0);
  const round = (r, x, y, z, material, flat = 1) => { const m = mesh(ball, material, x, y, z); m.scale.set(r, r * flat, r); return m; };
  const stalk = (long, x, z, lean) => { const m = mesh(cone, blade, x, 0, z); m.scale.y = long; m.rotation.set(lean * 0.6, 0, -lean); return m; };
  return {
    tree: tree(),
    bush: group(shadow(0.13), round(0.04, 0, 0.03, 0, leaf, 0.9), round(0.03, 0.008, 0.024, 0.036, light, 0.9), round(0.031, -0.006, 0.023, -0.036, light, 0.9)),
    grass: group(stalk(0.03, 0, 0, 0.05), stalk(0.024, 0.006, 0.004, 0.42), stalk(0.023, -0.006, 0.002, -0.45), stalk(0.019, 0.002, -0.006, 0.75), stalk(0.018, -0.003, 0.007, -0.8)),
    flower: group(stalk(0.03, 0, 0, 0), stalk(0.016, 0.003, 0, 0.7), ...[0, 1, 2, 3, 4].map((i) => round(0.0056, Math.cos(i * 1.257) * 0.0068, 0.032, Math.sin(i * 1.257) * 0.0068, petal, 0.5)), round(0.0048, 0, 0.0345, 0, heart, 0.8)),
    stone: group(shadow(0.05), round(0.016, 0, 0.006, 0, rock, 0.62), round(0.009, 0.013, 0.004, 0.011, rock, 0.62)),
  };
}

/** @param radius 받침 반지름(m) */
export function makeScenery({ motion, feetZ }, radius) {
  const kinds = patterns(), used = new Set();
  const things = THINGS.map(([kind, side, at, size], i) => {
    const one = used.has(kind) ? kinds[kind].clone() : kinds[kind]; used.add(kind);
    one.rotation.y = i * 2.4;
    return { one, x: side * radius, half: Math.sqrt(1 - side * side) * ROOM * radius, at, size: size * motion.scale };
  });
  const long = ROOM * radius;
  let gone = 0, last = null; // 지나온 거리(m)
  return {
    ...bundle(things.map(({ one }) => one)),
    follow(dog, k, t) {
      const m = dog.motion;
      gone += (last === null ? 0 : t - last) * m.pace * m.glided; last = t; // motion.js가 디딘 발을 뒤로 미는 빠르기
      for (const { one, x, half, at, size } of things) {
        const way = (((at - gone / (2 * long)) % 1) + 1) % 1, z = (way * 2 - 1) * long; // 줄마다 길이가 달라도 같은 간격으로 지나가서 서로 겹치지 않는다
        one.position.set(x, 0, feetZ + z);
        one.scale.setScalar(Math.max(1e-4, size * k * step(0, EDGE * radius, half - Math.abs(z))));
        one.visible = Math.abs(z) < half;
      }
    },
    /** 지나가는 동안 그림 크기가 바뀌지 않게, 풍경이 닿을 수 있는 자리를 모두 알려 준다 */
    reach(add) { for (const { one, x, half } of things) if (one === kinds.tree) for (const z of [-0.8, 0, 0.8]) for (const y of [0, TALL * motion.scale]) add(new THREE.Vector3(x, y, feetZ + z * half), 0.05); },
  };
}
