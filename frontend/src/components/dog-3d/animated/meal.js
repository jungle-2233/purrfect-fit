// 받침 위에서 음식 먹기: 음식이 앞에 툭 떨어지고, 고개를 숙여 냄새를 맡고, 먹어도 되는 것만 먹는다. 다 해서 4초쯤이다.
// 자세에 쓰는 값은 모두 서서히 바뀌게 해서, 먹는 도중에 다른 음식을 눌러도 움직임이 끊기지 않는다.
import * as THREE from "three";
import { ACTS, blend, clamp, mix, Pose, step } from "./acts.js";
import { makeFood } from "./foods.js";

const TAU = Math.PI * 2;
const DROP = 0.17, FALL = 0.3; // 떨어지는 높이(m, 보통 강아지)와 시간(초)
const SMELL = [0.26, 1.35]; // 고개를 숙이기 시작하는 때와 냄새를 다 맡는 때(음식을 놓은 뒤, 초)
const BITES = [1.6, 2.05, 2.5]; // 한 입씩 무는 때
const DONE = 3.05; // 다 먹고 고개를 드는 때
const TURNED = { refuse: { act: "refuse", from: 0.5, end: 2.5 }, puzzled: { act: "puzzled", from: 0, end: 2.7 } }; // 안 먹을 때 냄새를 맡고 이어서 하는 몸짓, 건너뛸 앞부분, 끝나는 때
const NOSE_OFF = 0.022; // 냄새를 맡을 때 입을 음식 위로 띄우는 높이
const AHEAD = 0.036; // 음식을 입보다 이만큼 앞에 놓는다. 바로 밑에 두면 머리에 가려진다
const SWALLOW = 0.13, CLEAR = 0.2; // 한 조각이 입으로 들어가는 시간, 음식을 치우는 시간

/**
 * @param {object} parts
 * @param parts.mouth 강아지 입의 자리. (앞으로, 아래로)만큼 옮길 수 있다
 * @param parts.onHearts 하트를 띄운다(개수, 기다릴 시간)
 */
export function createMeal({ scene, motion, mouth, onHearts }) {
  const scratch = new Pose(), at = new THREE.Vector3();
  const foods = []; // 나와 있는 음식. 맨 뒤가 지금 것이고 앞의 것들은 치우는 중이다
  const fading = []; // 도중에 그만둔 몸짓. 서서히 풀린다
  let now = null; // 지금 먹는 것 { food, likes, turned, low, t, bites, finish }
  let dive = 0, speed = 0, sniff = 0, chew = 0, dip = 0, laps = 0, glad = 0, act = null, clock = 0; // 숙이기, 킁킁, 씹기, 무느라 고개를 내리는 정도는 모두 이어서 바뀐다

  /** 하던 몸짓을 그만둔다. 자세는 서서히 풀린다 */
  function letGo(name, t, k = 1) { if (ACTS[name]) fading.push({ name, t, k }); }
  function stop() {
    if (!now) return;
    const { food, finish } = now;
    food.left = 0;
    if (act) letGo(act.name, act.t, act.k);
    act = null;
    now = null;
    finish();
  }

  /** 음식을 떨어뜨린다. reaction = "sniff"(먹는다) "refuse"(고개를 돌린다) "puzzled"(갸웃한다). 다 먹거나 그만두면 끝나는 Promise를 돌려준다 */
  function serve(look, reaction) {
    stop();
    const m = motion(), u = m.scale, food = makeFood(look, u);
    const low = m.lowFor(food.top * u), nose = m.lowFor((food.top + NOSE_OFF) * u);
    if (m.acting) letGo(m.acting, m.actT);
    m.acting = m.action = null;
    food.group.position.set(0, 0, low.z + AHEAD * u);
    food.t = 0;
    food.left = null; // 치우기 시작한 뒤의 시간
    for (const piece of food.pieces) piece.eaten = null;
    foods.push(food);
    scene.add(food.group);
    settle(food, 0);
    return new Promise((finish) => { now = { food, likes: reaction === "sniff", turned: TURNED[reaction], low: low.low, nose: nose.low, t: 0, bites: 0, finish }; });
  }

  /** 떨어지고 튀는 음식을 t초 뒤의 자리에 놓는다 */
  function settle({ pieces, shade, wide }, t) {
    let high = 0;
    pieces.forEach(({ mesh, at: [x, y, z, turn], eaten }, i) => {
      if (eaten !== null) return;
      const s = t - (i % 5) * 0.018, g = (2 * DROP) / FALL ** 2, bounce = s - FALL, hop = 0.42 * g * FALL * 0.42;
      const up = s < FALL ? DROP - 0.5 * g * Math.max(0, s) ** 2 : Math.max(0, hop * bounce - 0.5 * g * bounce ** 2);
      const spin = pieces.length > 1 ? 1 - clamp(s / FALL) : 0;
      mesh.position.set(x * (1 + 0.5 * spin), y + up, z * (1 + 0.5 * spin));
      mesh.rotation.set(spin * (1.4 + i), turn + spin * 2, spin * (i % 2 ? 1.2 : -1.2));
      mesh.scale.setScalar(0.4 + 0.6 * step(0, 0.1, s));
      high = Math.max(high, up);
    });
    shade.scale.setScalar(wide * (1 + 1.2 * high / DROP));
    shade.material.opacity = 1 - 0.75 * high / DROP;
  }

  /** 한 입 먹는다. 그릇은 담긴 것이 줄고, 나머지는 조각이 입으로 들어간다 */
  function bite({ food, bites }) {
    const { pieces, isBowl } = food;
    if (isBowl) return;
    const left = pieces.filter(({ eaten }) => eaten === null), n = Math.ceil(left.length / (BITES.length - bites + 1));
    for (const piece of left.slice(-n)) { piece.eaten = 0; piece.from = piece.mesh.position.clone(); } // 위에 쌓인 것부터
  }

  function eatStep(food, dt) {
    for (const piece of food.pieces) {
      if (piece.soup) {
        const full = food === now?.food ? 1 - now.bites / BITES.length : piece.full ?? 1;
        piece.full = mix(piece.full ?? 1, full, 1 - Math.exp(-dt / 0.12));
        piece.soup.scale.set(0.7 + 0.3 * piece.full, Math.max(0.02, piece.full), 0.7 + 0.3 * piece.full);
        piece.soup.position.y = 0.0036 + 0.0082 * piece.full;
        piece.soup.visible = piece.full > 0.03;
      }
      if (piece.eaten === null) continue;
      const k = clamp((piece.eaten += dt) / SWALLOW);
      at.copy(mouth(0, 0));
      food.group.worldToLocal(at);
      piece.mesh.position.lerpVectors(piece.from, at, k);
      piece.mesh.scale.setScalar(1 - k * k);
      piece.mesh.visible = k < 1;
    }
  }

  return {
    get isOn() { return now !== null; },
    serve, stop,
    /** motion.js가 자세를 만들 때 부른다 */
    pose(P, dt) {
      const m = motion();
      let goal = 0;
      if (now) {
        const { t, likes, turned } = now, smelling = t > SMELL[0] && t < SMELL[1];
        now.t += dt;
        if (smelling) goal = now.nose;
        if (likes && t >= SMELL[1] && t < DONE) goal = now.low;
        if (likes && now.bites < BITES.length && t >= BITES[now.bites]) { now.bites++; bite(now); }
        if (turned && t >= SMELL[1]) act ??= { name: turned.act, t: turned.from, k: 0 };
        if (t >= (likes ? DONE : SMELL[1] + turned.end - turned.from)) {
          const isHappy = likes;
          stop();
          if (isHappy) { m.play("nose"); onHearts(3, 0.1); }
        }
      }
      // 숙이는 정도는 용수철처럼 따라가서 목표가 갑자기 바뀌어도 매끄럽다
      for (let k = 0, h = dt / 4; k < 4; k++) { speed += ((goal - dive) * 190 - speed * 26) * h; dive += speed * h; }
      if (!now && Math.abs(dive) < 1e-3 && Math.abs(speed) < 1e-3) dive = speed = 0;
      m.dive = clamp(dive);
      clock += dt;
      const t = now?.t ?? 0, near = (goal, k, seconds) => k + (goal - k) * (1 - Math.exp(-dt / seconds)), isEating = now?.likes && t > BITES[0] - 0.12;
      sniff = near(now && t > SMELL[0] + 0.3 && t < SMELL[1] - 0.1 ? 1 : 0, sniff, 0.06);
      chew = near(isEating ? 1 : 0, chew, 0.07);
      dip = near(isEating ? Math.max(...BITES.map((at) => Math.exp(-(((t - at) / 0.09) ** 2)))) : 0, dip, 0.03);
      laps = near(now?.food.isBowl ? 1 : 0, laps, 0.1);
      glad = near(now?.likes ? 1 : 0, glad, 0.2);
      P.excited = Math.max(P.excited, glad);
      if (sniff > 0.001) {
        const puff = sniff * Math.max(0, Math.sin(TAU * 4.4 * clock)) ** 2, sweep = sniff * Math.sin(TAU * 0.95 * clock);
        P.turn("head", -5 * sniff - 3.4 * puff, 6 * sweep, 2 * sweep); P.turn("neck1", 1.6 * puff); P.turn("neck2", 0, 4 * sweep);
        P.flap[0] += 3 * puff; P.flap[1] += 3 * puff;
      }
      if (chew > 0.001) {
        const munch = 0.5 - 0.5 * Math.cos(TAU * 3.6 * clock);
        P.turn("neck2", 3.2 * dip); P.turn("head", 1.6 * munch * chew - 2 * dip, 0, 2.2 * Math.sin(TAU * 1.8 * clock) * chew);
        P.jaw += mix(13 * Math.max(dip, 0.62 * munch * chew), (9 + 5 * munch) * chew, laps);
        P.tongue = Math.max(P.tongue, 0.85 * munch * chew * laps); if (laps > 0.5) P.curl = 0.25;
      }
      if (act) {
        act.t += dt; act.k = Math.min(1, act.k + dt / 0.12);
        blendAct(P, act);
      }
      for (let i = fading.length - 1; i >= 0; i--) {
        const f = fading[i];
        f.t += dt; f.k -= dt / 0.34;
        if (f.k <= 0) fading.splice(i, 1); else blendAct(P, f);
      }
      m.holding = now !== null; // 먹는 동안은 헥헥거리지 않는다
    },
    /** 화면을 그리기 전에. 강아지 자세가 정해진 뒤 음식을 움직인다 */
    update(dt) {
      for (let i = foods.length - 1; i >= 0; i--) {
        const food = foods[i];
        food.t += dt;
        if (food.t < 1.2) settle(food, food.t);
        eatStep(food, dt);
        if (food.pieces.every(({ eaten }) => eaten !== null)) food.shade.visible = false;
        if (food.left === null) continue;
        food.left += dt;
        food.group.scale.setScalar(food.size * (1 - step(0, CLEAR, food.left)) + 1e-4);
        if (food.left >= CLEAR) { food.dispose(); foods.splice(i, 1); }
      }
    },
    eachThing(add) {
      for (const { group, pieces } of foods) for (const { mesh } of pieces) add(mesh.getWorldPosition(at), 0.055 * group.scale.x);
    },
    dispose() { stop(); for (const food of foods.splice(0)) food.dispose(); motion().dive = 0; motion().holding = false; },
  };

  function blendAct(P, { name, t, k }) {
    const { run, seconds } = ACTS[name], m = motion();
    if (t >= seconds) return;
    scratch.reset(); scratch.legs = P.legs;
    run(scratch, t, m.toward, m.facing);
    blend(P, scratch, step(0, 1, k));
  }
}
