// 첫 화면에서 우리 서비스를 보여 주는 장면: 산책(walk), 동물병원(vet), 호텔(hotel). 강아지는 그대로 두고 소품과 자세와 받침 색만 바꾼다.
// 길이는 모두 강아지 크기(m)에 곱하는 값이다. 옷을 갈아입는 장면은 소품 없이 옷만 바꾼다.
import * as THREE from "three";
import { clamp, step } from "./acts.js";
import { makeBed, makeLeash, makeSign, makeStethoscope, makeSuitcase } from "./service-props.js";
import { makeScenery } from "./walk-scenery.js";

const IN = 0.5, OUT = 0.22; // 소품이 나타나고 사라지는 시간(초)
const STEPS = 0.75; // 제자리에서 걸을 때 발을 내딛는 정도. 둘레의 풍경도 이 빠르기로 지나간다(walk-scenery.js)
const LIE = 0.7; // 엎드리는 시간
const HUSHED = new Set(["vet", "hotel"]); // 입을 다물고 있는 장면
const FLOOR = { walk: "#cfe0b4", vet: "#d5e8e4", hotel: "#eedbc9" };

/** 화면에서 본 자리를 받침 위의 자리로. right = 오른쪽, back = 강아지 뒤(받침 반지름의 배수). 처음 보는 각도(dog-stage.js의 START)에 맞췄다 */
const YAW = (50 * Math.PI) / 180;
const spot = (right, back) => [right * Math.cos(YAW) - back * Math.sin(YAW), -right * Math.sin(YAW) - back * Math.cos(YAW)];

const SCENES = {
  walk: [[makeScenery], [makeLeash]],
  vet: [[makeStethoscope], [makeSign, 0.84, 0.16, 1]],
  hotel: [[makeBed], [makeSuitcase, 0.8, 0.22, 1]],
};

/** 조금 지나쳤다가 제 크기로 돌아온다 */
const pop = (t) => { const k = clamp(t) - 1; return 1 + 2.4 * k ** 3 + 1.4 * k ** 2; };

/** @param parts { scene, getDog(), floor } */
export function createServices({ scene, getDog, floor }) {
  const samples = []; // 셰이더를 미리 준비하려고 만들어 둔 소품들. 버리면 셰이더도 함께 버려진다
  const shown = []; // 나와 있는 소품 { prop, t, left(치우기 시작한 뒤의 시간) }
  let now = null, lie = 0, radius = 1;

  function show(name) {
    if (name === now) return;
    if (HUSHED.has(now)) getDog().motion.holding = false; // 나갈 때 한 번만 푼다. 매번 풀면 먹는 동안 다문 입(meal.js)까지 풀린다
    now = name;
    for (const one of shown) one.left ??= 0;
    floor.tint(FLOOR[name] ?? null);
    const dog = getDog(), { motion } = dog;
    motion.eases = true; // 하던 몸짓을 뚝 끊지 않고 서서히 푼다
    motion.acting = null;
    if (motion.action === "walk") motion.action = null;
    (SCENES[name] ?? []).forEach(([make, right = 0, back = 0, size = 1], i) => {
      const prop = make(dog, radius), [x, z] = spot(right, back);
      if (!prop.follow) { prop.group.position.set(x * radius, 0, z * radius + dog.feetZ); prop.size = size * motion.scale; prop.group.scale.setScalar(1e-4); }
      prop.group.visible = false;
      scene.add(prop.group);
      shown.push({ prop, t: -0.12 - i * 0.08, left: null });
    });
  }

  return {
    show,
    /** 셰이더를 미리 준비할 때 쓸 소품을 하나씩 내준다 */
    *samples() {
      for (const [i, [make]] of Object.values(SCENES).flat().entries()) yield (samples[i] ??= make(getDog(), radius)).group;
    },
    get isOn() { return now !== null; },
    setRadius(r) { radius = r; },
    /** motion.js가 자세를 만들 때 */
    pose(P, dt) {
      const { motion } = getDog();
      if (now === "walk") { motion.action = "walk"; motion.left = 1; motion.isGroundStill = true; }
      else if (motion.walk === 0) motion.isGroundStill = false;
      lie = clamp(lie + (now === "hotel" ? dt : -dt) / LIE);
      if (HUSHED.has(now)) motion.holding = true;
      if (lie > 0) doze(P, motion, step(0, 1, lie));
      if (now === "vet") { P.turn("neck1", -6); P.turn("head", 2, 0, 7 * Math.sin(motion.time * 1.7)); P.calm *= 0.45; }
    },
    /** 자세를 다 만든 뒤. 들판에서 가지 않은 장면에는 running.js의 settle이 발을 모으므로, 그다음에 다시 내딛게 한다 */
    stride() { if (now === "walk") getDog().motion.glide = STEPS; },
    /** 화면을 그리기 전에, 강아지 자세가 정해진 뒤 */
    update(dt) {
      for (let i = shown.length - 1; i >= 0; i--) {
        const one = shown[i], { prop } = one;
        one.t += dt;
        if (one.left !== null) one.left += dt;
        const k = Math.max(1e-4, pop(one.t / IN)) * (one.left === null ? 1 : 1 - step(0, OUT, one.left));
        if (prop.follow) prop.follow(getDog(), Math.max(k, 1e-4), one.t); else prop.group.scale.setScalar(Math.max(k, 1e-4) * prop.size);
        prop.group.visible = one.t > 0;
        if (one.left >= OUT && one.left !== null) { prop.dispose(); scene.remove(prop.group); shown.splice(i, 1); }
      }
    },
    eachThing(add) {
      const box = new THREE.Box3(), at = new THREE.Vector3();
      for (const { prop } of shown) if (prop.group.visible) { if (prop.reach) { prop.reach(add); continue; } box.setFromObject(prop.group); for (const y of [box.min.y, box.max.y]) add(box.getCenter(at).setY(y), 0.05); }
    },
    dispose() { for (const { prop } of shown.splice(0)) { scene.remove(prop.group); prop.dispose(); } samples.splice(0).forEach((one) => one.dispose()); },
  };
}

/** 배를 깔고 엎드려 눈을 감는다. 다리를 접는 값은 walk/romp.js의 lie와 같다 */
function doze(P, { rest, scale, time }, k) {
  P.y -= ((0.56 * rest.thighL.y) / scale) * k;
  P.lift += 0.018 * k;
  for (const f of ["fL", "fR", "hL", "hR"]) {
    const q = P.feet[f], front = f[0] === "f";
    q.z += (front ? 0.05 : 0.035) * k;
    q.x += (f[1] === "L" ? 0.012 : -0.012) * k;
  }
  const breath = Math.sin(time * 1.9);
  P.turn("neck1", (24 + 1.2 * breath) * k); P.turn("neck2", 12 * k); P.turn("head", -14 * k, 0, 5 * k);
  P.lids = Math.max(P.lids, step(0.5, 1, k));
  P.calm *= 1 - 0.85 * k;
}
