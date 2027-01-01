// 강아지끼리 놀 때의 몸: 납작 엎드려 놀자고 하기, 눕기, 등으로 뒹굴기, 일어서서 앞발로 투닥거리기, 장난으로 물기, 킁킁 냄새 맡기, 상대 바라보기.
// 무엇을 언제 할지는 scenes.js가 정하고, 여기서는 지금 자세에서 그 자세로 부드럽게 옮긴다. 놀이가 언제 끊겨도 하던 자세에서 이어져 일어난다.
import * as THREE from "three";
import { clamp, during, step } from "../animated/acts.js";

const TAU = Math.PI * 2, DEG = 180 / Math.PI;
/** 자세마다 [따라가는 빠르기(클수록 빨리), 가장 빠른 빠르기(1초에)] */
const EASE = { bow: [9, 4], lie: [9, 3.2], roll: [8, 1.15], sniff: [8, 4], glee: [6, 4], curl: [6, 4], wiggle: [7, 4], gaze: [7, 4], paw: [9, 5], tug: [9, 5], thrash: [9, 6], jaw: [14, 160], rear: [9, 3.4], nip: [8, 5] };
const FREE = 0.35; // 이만큼 일어나야 발을 뗀다
const SQUASH = 0.45; // 누웠을 때 눌리고 남는 털의 두께
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** 지금 값 s = [값, 빠르기]를 goal로 옮긴다. 갑자기 바뀌지 않고, 지나치지도 않는다 */
export function ease(s, goal, [quick, most], dt) {
  for (let k = 0, h = dt / 4; k < 4; k++) {
    s[1] += (quick * quick * (goal - s[0]) - 2 * quick * s[1]) * h;
    s[1] = clamp(s[1], -most, most);
    s[0] += s[1] * h;
  }
  return s[0];
}

/** @param dog loadDog가 준 강아지 */
export function createRomp(dog) {
  const { motion } = dog;
  const now = Object.fromEntries(Object.keys(EASE).map((key) => [key, [0, 0]]));
  const look = [[0, 0], [0, 0]]; // 고개를 돌린 각도 [위아래, 옆]
  const nose = new THREE.Vector3(), neck = new THREE.Vector3(), swing = new THREE.Matrix4(), to = new THREE.Matrix4();
  let turns = 0; // 지금까지 구른 바퀴 수. 놀이가 바뀌면 여기서부터 센다
  let playing = null;
  let side = 1; // 구르는 쪽
  let beat = 0;

  let chin = null; // 등을 대고 누웠을 때 머리가 땅에 묻히지 않게 턱을 당기는 각도 { size, angle }
  function chinUp() {
    const size = motion.rest.head.y;
    if (chin?.size === size) return chin.angle;
    const { back, head } = dog.crown(SQUASH), { y, z } = motion.rest.neck1;
    let angle = 0;
    for (; angle < 85; angle += 3) {
      const c = Math.cos(angle / DEG), s = Math.sin(angle / DEG);
      let top = -Infinity;
      for (let i = 0; i < head.length; i += 2) top = Math.max(top, y + (head[i] - y) * c - (head[i + 1] - z) * s);
      if (top <= back) break;
    }
    chin = { size, angle };
    return angle;
  }

  const value = (key) => now[key][0];
  /** 몸이 옆으로 기운 정도(0 = 네 발로 섬, 1 = 등이 바닥에 닿음) */
  const over = () => (1 - Math.cos(value("roll") * TAU)) / 2;

  /** 뼈 위의 한 점(처음 자세의 자리)이 지금 들판에서 있는 자리 */
  function onBone(name, p, out) {
    const o = motion.names.indexOf(name) * 12, n = motion.now;
    return out.set(n[o] * p.x + n[o + 1] * p.y + n[o + 2] * p.z + n[o + 3], n[o + 4] * p.x + n[o + 5] * p.y + n[o + 6] * p.z + n[o + 7], n[o + 8] * p.x + n[o + 9] * p.y + n[o + 10] * p.z + n[o + 11]);
  }

  /** 코가 at을 가리키게 고개를 돌린다. k = 바라보는 정도 */
  function gaze(P, at, k, dt) {
    let down = 0, aside = 0;
    if (at) {
      onBone("neck1", motion.rest.neck1, neck);
      const { rest, at: me } = motion, dx = at.x - neck.x, dz = at.z - neck.z;
      nose.copy(dog.mouth).sub(rest.neck1);
      aside = clamp(turnTo(me.yaw, Math.atan2(dx, dz)) * DEG, -95, 95);
      down = clamp((Math.atan2(nose.y, nose.z) - Math.atan2(at.y - neck.y, Math.max(0.06 * motion.scale, Math.hypot(dx, dz)))) * DEG, -45, 62);
    }
    const x = ease(look[0], down * k, [8, 260], dt), y = ease(look[1], aside * k, [8, 300], dt);
    P.turn("chest", 0, y * 0.06);
    P.turn("neck1", x * 0.55, y * 0.28);
    P.turn("neck2", x * 0.45, y * 0.3);
    P.turn("head", -x * 0.35, y * 0.36);
  }

  /** 앞을 낮추고 엉덩이를 든다 */
  function bow(P, k) {
    const { rest, scale } = motion, long = rest.upperL.z - rest.thighL.z, drop = 0.56 * rest.upperL.y, a = Math.asin(clamp(drop / long, 0, 0.62)) * DEG;
    P.turn("pelvis", a * k);
    P.turn("spine", 4 * k);
    P.turn("neck1", -0.62 * a * k);
    P.turn("neck2", -0.3 * a * k);
    P.turn("head", -0.12 * a * k);
    P.z -= 0.02 * k;
    P.tuck -= 0.75 * k; // 꼬리를 든다
    for (const f of ["fL", "fR"]) {
      const q = P.feet[f];
      q.z += (0.42 * rest.upperL.y * k) / scale;
      q.x += (f === "fL" ? 0.014 : -0.014) * k;
    }
  }

  /** 배를 깔고 엎드린다. 구르는 동안에는 발이 땅에서 떨어져 배 위로 접힌다 */
  function lie(P, k, wiggle) {
    const { rest, scale } = motion, up = over(), fold = step(0.06, 0.5, up), t = beat, part = fold / Math.max(fold, value("rear"), 1e-6); // 일어섰다가 넘어지는 동안에는 두 자세의 앞발을 섞는다
    P.y -= ((0.56 * rest.thighL.y) / scale) * k * (1 - fold);
    for (const f of ["fL", "fR", "hL", "hR"]) {
      const q = P.feet[f], front = f[0] === "f", s = f[1] === "L" ? 1 : -1, phase = (front ? 0 : 1.9) + (s > 0 ? 0 : Math.PI * 0.85);
      const w = Math.sin(TAU * 1.5 * t + phase) * wiggle, v = Math.cos(TAU * 1.5 * t + phase) * wiggle;
      q.z += (front ? 0.05 : 0.035) * k * (1 - fold);
      q.x += s * (0.012 * k * (1 - fold) + (front ? 0.012 : 0.05) * fold);
      q.reach = Math.max(q.reach, fold);
      q.up += ((front ? -0.5 : -0.6) + 0.13 * w) * (front ? part : 1);
      q.ahead += ((front ? 0.3 : 0.1) + 0.13 * v) * (front ? part : 1);
      q.tilt += (front ? 62 + 14 * w : 26 + 16 * v) * fold;
      q.toe += (front ? 78 + 12 * v : 40 + 14 * w) * fold;
    }
    // 등으로 누우면 턱을 당겨 머리를 땅 위에 두고, 몸을 좌우로 비튼다
    const s = Math.sin(TAU * 0.75 * t) * wiggle * fold;
    P.turn("spine", 5 * fold, 0, 0);
    P.turn("pelvis", 0, 11 * s, 5 * s);
    P.turn("spine", 0, -13 * s);
    P.turn("chest", 0, -11 * s);
    P.turn("neck1", 0.5 * chinUp() * fold, 14 * s);
    P.turn("neck2", 0.35 * chinUp() * fold, 12 * s);
    P.turn("head", 0.15 * chinUp() * fold, 12 * s, 8 * s);
    P.calm *= 1 - 0.6 * fold;
    P.flap[0] += 16 * fold;
    P.flap[1] += 16 * fold;
    P.jaw += 9 * fold;
    P.tongue = Math.max(P.tongue, 0.75 * fold);
  }

  /** 뒷발로 일어서서 두 앞발로 상대를 번갈아 툭툭 친다 */
  function box(P, k) {
    const part = k / Math.max(k, step(0.06, 0.5, over()));
    P.rear = Math.max(P.rear, k);
    for (const [f, late] of [["fL", 0], ["fR", Math.PI * 0.85]]) {
      const w = Math.sin(TAU * 1.9 * beat + late), v = Math.cos(TAU * 1.9 * beat + late), q = P.feet[f];
      q.reach = Math.max(q.reach, k);
      q.up += (0.05 + 0.2 * w) * part;
      q.ahead += (0.72 + 0.14 * v) * part;
      q.tilt += (-14 - 18 * w) * k;
      q.toe += (24 - 18 * w) * k;
    }
    P.turn("pelvis", 0, 0, 4 * Math.sin(TAU * 0.95 * beat) * k);
    P.turn("chest", 0, 6 * Math.sin(TAU * 0.95 * beat + 0.6) * k);
  }

  /** 입을 벌렸다 다물며 살살 문다. 서 있으면 몸도 같이 들이민다 */
  function nip(P, k) {
    const w = (late) => Math.sin(TAU * 1.15 * beat + late) * k, bite = 0.5 + 0.5 * Math.sin(TAU * 2.3 * beat);
    P.jaw += (6 + 15 * bite) * k;
    P.turn("neck1", 3 * w(1), 8 * w(0));
    P.turn("neck2", 4 * w(1.4), 7 * w(-0.4));
    P.turn("head", -4 * w(1.8), 6 * w(-0.8), 13 * w(0.5));
    const up = 1 - over();
    P.z += (0.022 + 0.022 * w(1.2)) * k * up;
    P.y -= 0.022 * k * up;
    P.turn("pelvis", 5 * k * up);
  }

  /** 줄을 물고 뒤로 버티며, 몇 번씩 고개를 턴다 */
  function tug(P, k) {
    const t = beat, jerk = during(0.7, 0.8, 1.45, 1.6, t % 2.3) * k, heave = Math.sin(TAU * 1.3 * t) * k, shake = (late) => Math.sin(TAU * 4.2 * t + late) * jerk;
    P.z -= (0.03 + 0.01 * heave) * k;
    P.y -= 0.026 * k;
    P.turn("pelvis", 5 * k + 1.5 * heave);
    P.turn("neck1", 15 * k, 5 * shake(-0.4));
    P.turn("neck2", 6 * k);
    P.turn("head", -13 * k + 3 * heave, 12 * shake(0), 8 * shake(0.8));
    P.feet.fL.z += 0.026 * k;
    P.feet.fR.z += 0.02 * k;
    P.feet.hL.z -= 0.01 * k;
    P.feet.hR.z -= 0.004 * k;
    P.flap[0] -= 5 * k;
    P.flap[1] -= 5 * k;
  }

  /** 문 줄을 신나게 턴다 */
  function thrash(P, k) {
    const w = (late) => k * Math.sin(TAU * 3 * beat - late);
    P.turn("neck1", -4 * k, 12 * w(0));
    P.turn("neck2", -2 * k, 10 * w(0.5));
    P.turn("head", 0, 14 * w(0.9), 10 * w(0));
  }

  /** 만든 자세를 앞뒤로 뻗은 몸통을 축으로 굴리고, 가장 낮은 곳이 땅에 닿게 올린다 */
  function settle(M) {
    const angle = value("roll") * TAU * side, up = over(), k = step(0, 0.12, up), { x, z, yaw } = motion.at;
    if (k <= 0) return;
    const mid = motion.rest.chest.y, axis = nose.set(Math.sin(yaw), 0, Math.cos(yaw));
    swing.makeTranslation(x, mid, z).multiply(to.makeRotationAxis(axis, angle)).multiply(to.makeTranslation(-x, -mid, -z));
    const e = swing.elements;
    for (let o = 0; o < M.length; o += 12) for (let j = 0; j < 4; j++) {
      const a = M[o + j], b = M[o + 4 + j], c = M[o + 8 + j], one = j === 3 ? 1 : 0;
      M[o + j] = e[0] * a + e[4] * b + e[8] * c + e[12] * one;
      M[o + 4 + j] = e[1] * a + e[5] * b + e[9] * c + e[13] * one;
      M[o + 8 + j] = e[2] * a + e[6] * b + e[10] * c + e[14] * one;
    }
    const lift = -dog.lowest(SQUASH) * k;
    for (let o = 0; o < M.length; o += 12) M[o + 7] += lift;
  }
  motion.over = settle;

  return {
    onBone,
    /** 발을 떼도 될 만큼 일어났는지 */
    get isUp() { return value("lie") < FREE && value("rear") < FREE && over() < 0.06; },
    /** 뒷발로 일어선 정도 */
    get rear() { return clamp(value("rear")); },
    /** 놀던 자세가 남아 있는지 */
    get isBusy() { return Object.values(now).some(([v, speed], i) => (i === 2 ? over() > 1e-3 : Math.abs(v) > 0.01) || Math.abs(speed) > 0.05); },
    /**
     * 매 장면 자세를 만들 때.
     * @param want 하고 싶은 자세 { bow, lie, roll(바퀴 수), side(구르는 쪽), sniff, glee, curl, wiggle, paw, tug(줄을 물고 버팀), thrash(문 줄을 턴다), rear(일어서서 앞발로 친다), nip(살살 문다), jaw(입을 벌린 각도) }. null이면 하던 자세를 풀고 선다
     * @param at 바라볼 자리(없으면 null)
     * @param id 놀이의 번호. 바뀌면 바퀴 수를 새로 센다
     */
    pose(P, dt, want, at = null, id = null) {
      if (want && id !== playing) turns = Math.round(value("roll"));
      playing = want ? id : null;
      beat += dt;
      const goal = want ?? {}, rolled = want ? turns + (goal.roll ?? 0) : Math.round(value("roll"));
      if (goal.side && over() < 0.01) side = goal.side;
      const before = value("roll");
      for (const key of Object.keys(EASE)) if (key !== "roll" && key !== "lie") ease(now[key], goal[key] ?? 0, EASE[key], dt);
      ease(now.roll, rolled, EASE.roll, dt);
      ease(now.lie, want ? (goal.lie ?? 0) : over() > 0.12 ? 1 : 0, EASE.lie, dt); // 등을 대고 있으면 먼저 몸을 돌린 다음 일어난다
      // 구른 만큼 옆으로 간다
      const { at: me, scale } = motion, away = (value("roll") - before) * TAU * side * 0.075 * scale;
      me.x -= Math.cos(me.yaw) * away;
      me.z += Math.sin(me.yaw) * away;

      const k = clamp(value("bow")), low = clamp(value("lie")), wiggle = clamp(value("wiggle"));
      if (k > 1e-3) bow(P, k);
      if (low > 1e-3 || over() > 1e-3) lie(P, low, wiggle);
      gaze(P, at, clamp(value("gaze")) * (1 - over()), dt);
      if (value("tug") > 1e-3) tug(P, clamp(value("tug")));
      if (value("thrash") > 1e-3) thrash(P, clamp(value("thrash")));
      if (value("rear") > 1e-3) box(P, clamp(value("rear")));
      if (value("nip") > 1e-3) nip(P, clamp(value("nip")));
      P.jaw += value("jaw");
      const smell = value("sniff"), q = Math.max(0, Math.sin(TAU * 4.2 * beat)) * step(-0.3, 0.3, Math.sin(TAU * 0.45 * beat)) * smell;
      P.turn("neck1", 1.5 * q);
      P.turn("head", -3.2 * q, 3 * Math.sin(TAU * 0.7 * beat) * smell);
      P.flap[0] += 3 * q;
      P.flap[1] += 3 * q;
      const bend = value("curl");
      P.turn("spine", 0, 9 * bend);
      P.turn("chest", 0, 11 * bend);
      P.excited = Math.max(P.excited, clamp(value("glee")));
      const paw = value("paw");
      if (paw > 0.01) {
        const tap = Math.max(0, Math.sin(TAU * 1.6 * beat)) * paw, foot = P.feet.fR;
        foot.y += 0.05 * tap;
        foot.z += 0.035 * tap;
        foot.tilt += 30 * tap;
        foot.toe += 40 * tap;
      }
      motion.holding ||= smell > 0.3; // 냄새를 맡는 동안에는 입을 다문다
    },
  };
}
