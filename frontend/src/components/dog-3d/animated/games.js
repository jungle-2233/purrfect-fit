// 콩이 화면의 들판에서 장난감으로 하는 놀이: 공 던지고 물어 오기, 터그 놀이. 누른 곳으로 뛰어가는 일은 play.js가 맡는다.
// 자세는 motion.js가 만들고, 여기서는 어디로 가서 무엇을 할지를 정한다. 길이에는 강아지 크기(u)를 곱한다.
import * as THREE from "three";
import { clamp, during, step } from "./acts.js";
import { makeBall, makeRope, ROPE_BITES, ROPE_ENDS } from "./toys.js";

const TAU = Math.PI * 2;
const THROW = 2.2; // 공이 날아가는 가장 먼 거리
const BALL_AT = [0.42, 0.2]; // 강아지 옆에 장난감이 놓이는 자리: [화면 오른쪽, 보는 사람 쪽]
const ROPE_AT = [-0.46, 0.2];
const FALL = 0.3; // 장난감을 새로 놓을 때 떨어지는 높이
const NEAR = 0.75; // 줄을 든 손이 이보다 멀면 강아지가 다가온다
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param {object} parts
 * @param parts.go 강아지를 바닥 위의 한 점으로 데려가는 함수(running.js)
 * @param parts.axes 화면의 오른쪽(side)과 보는 사람 쪽(near)을 바닥 위의 방향으로 돌려주는 함수
 * @param parts.mouth 강아지 입의 자리. (앞으로, 아래로)만큼 옮길 수 있다
 * @param parts.isSeen 그 점이 화면에 보이는지
 * @param parts.halfWide 그 점이 있는 깊이에서 화면에 보이는 폭의 절반(m)
 * @param parts.onHearts 하트를 띄운다(개수, 기다릴 시간)
 */
export function createGames({ scene, motion, go, axes, mouth, onBone, isSeen, halfWide, onHearts }) {
  const ball = makeBall(), rope = makeRope(), toys = new THREE.Group();
  toys.add(ball.mesh, ball.shade, rope.group);
  toys.visible = false;
  scene.add(toys);
  ball.size(0.029 * motion().scale);
  rope.size(motion().scale);

  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const home = { x: 0, z: 0 }; // 공을 물고 돌아올 자리, 터그를 하며 버티는 자리
  const pull = V(); // 터그에서 끌려간 만큼
  const gaze = [0, 0]; // 고개를 돌린 각도 [위아래, 옆]
  let state = "idle"; // idle(안 노는 중) watch(공을 든 손 보기) fetch(물어 오기) offer(줄을 든 손 보기) tug won
  let phase = "chase"; // 물어 오기: chase → bite → bring → drop
  let t = 0;
  let hand = null; // 손에 든 것 { what, at, trail }
  let bitten = -1, held = -1; // 줄에서 강아지가 문 마디, 손이 잡은 마디
  let snap = 1, tense = 0, tidy = 0, jaw = 0, lost = 0;

  const set = (next) => { state = next; t = 0; };

  /** 제자리에서 그 점을 볼 수 있게 몸을 돌린다. 고개만 돌려도 보이면 가만히 있는다 */
  function face(at, dt) {
    const m = motion(), want = Math.atan2(at.x - m.at.x, at.z - m.at.z);
    if (m.action === "walk" || Math.abs(turnTo(m.at.yaw, want)) > 1.1) go(m.at.x, m.at.z, dt, { stop: 1, yaw: want });
  }
  function stand() {
    const m = motion();
    m.acting = null;
    if (m.action === "walk") m.action = null;
    m.wantRun = false;
  }

  // ---- 장난감 놓기
  /** 강아지 옆에서 장난감이 놓일 자리. 화면 밖으로 나가지 않게 폭을 줄인다 */
  function nook([aside, front]) {
    const m = motion(), u = m.scale, { side, near } = axes(), at = V(m.at.x, 0, m.at.z).addScaledVector(near, front * u);
    return at.addScaledVector(side, Math.sign(aside) * Math.min(Math.abs(aside) * u, Math.max(0.1 * u, halfWide(at) - 0.08 * u)));
  }
  function placeBall() {
    const at = nook(BALL_AT);
    ball.at.set(at.x, ball.r + FALL * motion().scale, at.z);
    ball.v.set(0, 0, 0);
    ball.held = ball.resting = false;
  }
  function placeRope() {
    const at = nook(ROPE_AT), { side } = axes();
    rope.pins.clear();
    rope.lay(at.x, at.z, Math.atan2(side.z, side.x) + 0.12);
    rope.drop(FALL * motion().scale);
    tidy = 0;
  }
  /** 강아지가 멀리 뛰어가 장난감이 안 보이게 되면, 멈춰 선 곳 옆에 다시 놓는다 */
  function keepNear(dt) {
    const isNew = !toys.visible, isLost = isNew || !isSeen(ball.at) || !isSeen(rope.p[9]);
    lost = isLost ? lost + dt : 0;
    if (lost < 0.5) return;
    if (isNew || !isSeen(ball.at)) placeBall();
    if (isNew || !isSeen(rope.p[9])) placeRope();
    lost = 0;
    toys.visible = true;
  }

  // ---- 손
  /** 손이 움직이던 쪽으로 던진다. 위로 올리면 높이 뜨면서 멀리 간다 */
  function throwBall(trail) {
    const m = motion(), u = m.scale, last = trail.at(-1), isMoving = performance.now() - last[0] < 130, first = trail.findLast(([at]) => last[0] - at >= 60) ?? trail[0];
    const v = V();
    if (isMoving && last[0] > first[0]) v.copy(last[1]).sub(first[1]).multiplyScalar(1000 / (last[0] - first[0]));
    const { side, near } = axes(), x = clamp(v.dot(side), -1.5 * u, 1.5 * u), y = clamp(v.y, 0, 1.6 * u);
    ball.held = ball.resting = false;
    if (Math.hypot(x, y) < 0.12 * u) return set("idle"); // 그냥 내려놓았다
    ball.v.set(0, 0.45 * u + y * 0.75, 0).addScaledVector(side, x * 0.75).addScaledVector(near, -y * 0.95);
    // 멈출 자리를 미리 셈해서, 너무 멀거나 화면 밖이면 그만큼 약하게 던진다
    const from = ball.at.clone(), far = ball.reach(u), end = from.clone().add(far);
    const away = -far.dot(near), aside = far.dot(side), room = Math.max(0.1 * u, halfWide(end) - 0.1 * u);
    const middle = V(m.at.x, 0, m.at.z).sub(from).dot(side); // 화면 가운데(강아지)까지
    const slow = away > THROW * u ? (THROW * u) / away : 1;
    const wanted = clamp(aside * slow, middle - room, middle + room);
    ball.v.addScaledVector(near, (1 - slow) * y * 0.95).addScaledVector(side, aside ? (wanted / aside - 1) * x * 0.75 : 0);
    home.x = m.at.x;
    home.z = m.at.z;
    set("fetch");
    phase = "chase";
  }

  // ---- 장면마다
  function fetchStep(P, dt) {
    const m = motion(), u = m.scale, reach = m.reachZ, dx = ball.at.x - m.at.x, dz = ball.at.z - m.at.z, d = Math.hypot(dx, dz) || 1;
    if (phase === "chase") {
      m.wantBow = false;
      const isSlow = Math.hypot(ball.v.x, ball.v.z) < 0.35 * u && ball.at.y < ball.r * 1.6;
      const isThere = t > 0.18 && go(ball.at.x - (dx / d) * reach, ball.at.z - (dz / d) * reach, dt, { fast: true, stop: 0.02, yaw: Math.atan2(dx, dz) });
      if (isThere && isSlow) phase = "bite";
      return { gazeAt: d > 0.5 * u ? ball.at : null };
    }
    if (phase === "bite") {
      m.wantBow = true;
      ball.v.multiplyScalar(0.8);
      if (m.bow >= 1) { ball.held = true; phase = "bring"; t = 0; }
      return { jaw: m.bow > 0.4 ? 20 : 0 };
    }
    if (phase === "bring") {
      m.wantBow = false;
      const { near, side } = axes(), yaw = Math.atan2(near.x + side.x * 0.5, near.z + side.z * 0.5); // 비스듬히 앞을 보고 선다
      if (t > 0.12 && go(home.x, home.z, dt, { fast: true, stop: 0.03, yaw })) { phase = "drop"; t = 0; }
      return { holding: true, jaw: 17 };
    }
    const holding = m.bow < 0.97;
    m.wantBow = t < 0.75;
    if (!holding && ball.held) {
      ball.held = ball.resting = false;
      ball.v.copy(axes().side).multiplyScalar(0.3 * u);
    }
    if (t > 1) { set("idle"); m.play("joy"); onHearts(3, 0.12); }
    return { holding, jaw: ball.held ? 17 : 0 };
  }

  function offerStep(P, dt) {
    const m = motion(), u = m.scale, at = hand.at, lip = mouth(), { side, near } = axes();
    const dx = m.at.x - at.x, dz = m.at.z - at.z;
    // 손에서 멀면 옆모습이 보이게 손의 옆으로 다가간다
    if (m.action === "walk" || Math.hypot(dx, dz) > NEAR * u) {
      const s = dx * side.x + dz * side.z < 0 ? -1 : 1, x = at.x + (side.x * s * 0.92 - near.x * 0.38) * 0.42 * u, z = at.z + (side.z * s * 0.92 - near.z * 0.38) * 0.42 * u;
      if (Math.hypot(x - m.at.x, z - m.at.z) > 0.06 * u) go(x, z, dt, { fast: Math.hypot(dx, dz) > 0.9 * u, stop: 0.05 });
      else face(at, dt);
    } else face(at, dt);
    let best = at.distanceTo(lip) * 0.8; // 손을 입에 가져다 대도 반대쪽을 문다
    rope.p.forEach((p, i) => { if (Math.abs(i - held) >= 9) best = Math.min(best, p.distanceTo(lip)); });
    const keen = 1 - step(0.15 * u, 0.32 * u, best);
    P.excited = keen;
    P.turn("neck1", 5 * keen);
    P.z += 0.020 * keen;
    if (best < 0.14 * u && jaw > 8) {
      bitten = ROPE_BITES[held === ROPE_ENDS[0] ? 1 : 0];
      snap = tense = 0;
      pull.set(0, 0, 0);
      stand();
      home.x = m.at.x;
      home.z = m.at.z;
      set("tug");
    }
    return { gazeAt: at, jaw: 20 * keen, holding: true };
  }

  /** 문 줄을 당기는 손의 자리. 손이 머리 위나 뒤에 있으면 줄이 머리를 뚫으므로, 입보다 앞으로 옮긴다 */
  function pulling(lip) {
    const { scale, at: { yaw } } = motion(), front = V(Math.sin(yaw), 0, Math.cos(yaw)), d = hand.at.clone().sub(lip);
    return hand.at.clone().addScaledVector(front, Math.max(0, Math.max(0.06 * scale, 0.8 * d.y) - d.dot(front)));
  }
  /** 버티며 뒤로 당기고, 몇 번씩 고개를 턴다 */
  function tugStep(P, dt) {
    const m = motion(), u = m.scale, lip = mouth(), long = (rope.long * Math.abs(held - bitten)) / ROPE_ENDS[1];
    const d = pulling(lip).sub(lip), flat = Math.hypot(d.x, d.z) || 1, dir = V(d.x / flat, 0, d.z / flat);
    tense += (step(0.70 * long, 0.94 * long, d.length()) - tense) * (1 - Math.exp(-dt * 9));
    const k = tense, jerk = during(0.7, 0.8, 1.45, 1.6, t % 2.3) * k, heave = Math.sin(TAU * 1.3 * t) * k, shake = (late) => Math.sin(TAU * 4.2 * t + late) * jerk;
    const dx = hand.at.x - m.at.x, dz = hand.at.z - m.at.z;
    if (Math.hypot(dx, dz) > 0.15 * u) m.at.yaw += turnTo(m.at.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-dt * 3.2)); // 손이 등 위에 있을 때는 돌지 않는다
    const over = d.length() - long * 0.96;
    pull.addScaledVector(dir, over * dt * (over > 0 ? 4 : 2.6)).addScaledVector(dir, -(0.05 * k * u + jerk * 0.05 * u) * dt).clampLength(0, 0.17 * u);
    m.at.x += (home.x + pull.x - m.at.x) * Math.min(1, dt * 10);
    m.at.z += (home.z + pull.z - m.at.z) * Math.min(1, dt * 10);
    P.z -= (0.030 + 0.010 * heave) * k;
    P.y -= 0.026 * k;
    P.turn("pelvis", 5 * k + 1.5 * heave);
    P.turn("neck1", 15 * k, 6 * shake(-0.4));
    P.turn("neck2", 6 * k);
    P.turn("head", -13 * k + 3 * heave, 15 * shake(0), 9 * shake(0.8));
    P.feet.fL.z += 0.026 * k;
    P.feet.fR.z += 0.020 * k;
    P.feet.hL.z -= 0.010 * k;
    P.feet.hR.z -= 0.004 * k;
    P.excited = 0.9;
    P.flap[0] -= 5 * k;
    P.flap[1] -= 5 * k;
    return { holding: true, jaw: 5 };
  }

  /** 줄을 물고 신나게 턴 다음 내려놓는다 */
  function wonStep(P) {
    const m = motion(), k = during(0.1, 0.3, 1.15, 1.4, t), w = (late) => k * Math.sin(TAU * 3 * t - late);
    P.turn("neck1", -4 * k, 12 * w(0));
    P.turn("neck2", -2 * k, 10 * w(0.5));
    P.turn("head", 0, 14 * w(0.9), 10 * w(0));
    P.excited = 1;
    m.wantBow = t > 1.5 && t < 2.25;
    if (t > 1.5 && m.bow > 0.9 && bitten >= 0) {
      rope.pins.delete(bitten);
      bitten = -1;
      const { side } = axes(), middle = rope.p[9];
      rope.plan(middle.x, middle.z, Math.atan2(side.z, side.x) + 0.12);
      tidy = 1;
    }
    if (t > 2.5) { set("idle"); m.play("joy"); onHearts(3, 0.12); }
    return bitten < 0 ? {} : { holding: true, jaw: 5 };
  }

  /** 고개로 바라본다 */
  function look(P, at, dt) {
    let x = 0, y = 0;
    if (at) {
      const m = motion(), head = onBone("head", m.rest.head), dx = at.x - head.x, dz = at.z - head.z;
      y = clamp((turnTo(m.at.yaw, Math.atan2(dx, dz)) / Math.PI) * 180, -78, 78);
      x = clamp((-Math.atan2(at.y - head.y, Math.hypot(dx, dz)) / Math.PI) * 180, -28, 24);
    }
    const k = 1 - Math.exp(-dt * 7);
    gaze[0] += (x - gaze[0]) * k;
    gaze[1] += (y - gaze[1]) * k;
    P.turn("neck1", gaze[0] * 0.3, gaze[1] * 0.28);
    P.turn("neck2", gaze[0] * 0.25, gaze[1] * 0.32);
    P.turn("head", gaze[0] * 0.35, gaze[1] * 0.36);
  }

  const STEPS = { idle: () => ({}), watch: (P, dt) => { face(ball.at, dt); return { gazeAt: ball.at }; }, fetch: fetchStep, offer: offerStep, tug: tugStep, won: wonStep };

  return {
    toys,
    keepNear,
    get isPlaying() { return state !== "idle"; },
    /** 카메라가 봐야 할 곳. 공을 물어 올 때는 던진 자리와 강아지의 사이를 본다 */
    focus(out) {
      const { x, z } = motion().at, k = state === "fetch" ? 0.5 : 1;
      return out.set(home.x + (x - home.x) * k, 0, home.z + (z - home.z) * k);
    },
    /** 누른 곳에 잡을 장난감이 있는지. grip(점) = 그 점에서 손끝의 크기(m) */
    touched(ray, grip) {
      if (!toys.visible) return null;
      if (state !== "tug" && state !== "won" && !ball.held && ray.distanceToPoint(ball.at) < ball.r * 1.1 + grip(ball.at)) return { what: "ball", at: ball.at.clone() };
      if (state !== "idle" && !(state === "fetch" && phase === "drop" && !ball.held)) return null; // 공을 내려놓은 뒤에는 바로 줄을 잡을 수 있다
      let best = 1, i = -1;
      rope.p.forEach((p, k) => {
        const d = ray.distanceToPoint(p) / (rope.reach(k) * 0.6 + grip(p));
        if (d < best) { best = d; i = k; }
      });
      return i < 0 ? null : { what: "rope", at: rope.p[i].clone(), i };
    },
    grab({ what, at, i }) {
      stand();
      hand = { what, at: at.clone(), trail: [[performance.now(), at.clone()]] };
      motion().wantBow = false;
      if (what === "ball") {
        ball.held = true;
        ball.resting = false;
        set("watch");
        return;
      }
      held = Math.abs(i - ROPE_ENDS[0]) < Math.abs(i - ROPE_ENDS[1]) ? ROPE_ENDS[0] : ROPE_ENDS[1];
      set("offer");
    },
    drag(at) {
      hand.at.copy(at).setY(Math.max(at.y, hand.what === "ball" ? ball.r : rope.r));
      hand.trail.push([performance.now(), hand.at.clone()]);
      if (hand.trail.length > 12) hand.trail.shift();
    },
    release() {
      if (!hand) return;
      const { what, trail } = hand;
      hand = null;
      if (what === "ball") return throwBall(trail);
      rope.pins.delete(held);
      held = -1;
      if (motion().action === "walk") motion().action = null;
      set(state === "tug" ? "won" : "idle");
    },
    /** 노는 동안 땅을 눌렀을 때. 공을 물어 오는 중이면 그리로 가져온다 */
    bringTo(x, z) {
      if (state !== "fetch" || phase === "drop") return;
      home.x = x;
      home.z = z;
    },
    /** 받침으로 돌아갈 때: 하던 놀이를 그만둔다 */
    stop() {
      stand();
      hand = null;
      bitten = held = -1;
      rope.pins.clear();
      if (ball.held) {
        ball.held = ball.resting = false;
        ball.v.set(0, 0, 0);
      }
      motion().wantBow = false;
      set("idle");
    },
    /** motion.js가 자세를 만들 때 */
    pose(P, dt) {
      t += dt;
      const m = motion(), { gazeAt = null, jaw: open = 0, holding = false } = STEPS[state](P, dt);
      look(P, m.wantBow ? null : gazeAt, dt);
      jaw += (open - jaw) * (1 - Math.exp(-dt * 16));
      P.jaw += jaw;
      m.holding = holding || open > 0;
    },
    /** 화면을 그리기 전에. 강아지 자세가 정해진 뒤 물건을 붙인다 */
    update(dt) {
      if (!toys.visible) return;
      const m = motion(), u = m.scale;
      if (hand?.what === "ball") ball.at.lerp(hand.at, 1 - Math.exp(-dt * 22));
      else if (state === "fetch" && ball.held) ball.at.copy(mouth(0.017 * u, 0.004 * u));
      else ball.fly(dt, u);
      if (bitten >= 0) {
        snap = Math.min(1, snap + dt / 0.22);
        const lip = mouth(-0.010 * u, -0.002 * u);
        rope.pins.set(bitten, snap < 1 ? rope.p[bitten].clone().lerp(lip, snap * snap) : lip);
      }
      if (held >= 0 && hand) {
        let at = hand.at.clone();
        if (bitten >= 0) { // 줄보다 멀리 당기지 못한다
          const lip = rope.pins.get(bitten), long = (Math.abs(held - bitten) / ROPE_ENDS[1]) * rope.long * 1.02;
          at = pulling(lip);
          const d = at.clone().sub(lip);
          if (d.length() > long) at.copy(lip).addScaledVector(d, long / d.length());
        }
        const now = rope.pins.get(held) ?? rope.p[held].clone();
        rope.pins.set(held, now.lerp(at, 1 - Math.exp(-dt * 26)));
      }
      // 문 줄 끝의 공이 얼굴과 목으로 파고들지 않게
      rope.solid = bitten >= 0 ? [[mouth(-0.034 * u, -0.004 * u), 0.021 * u], [onBone("head", m.rest.head), 0.058 * u], [onBone("neck1", m.rest.neck1), 0.062 * u]] : [];
      rope.move(dt, u);
      if (tidy > 0 && !rope.pins.size) { rope.tidy(1 - Math.exp(-dt * 5)); tidy -= dt / 2.2; }
      ball.draw();
      rope.draw();
    },
    /** 풀을 눕힐 자리 넷: 공, 그리고 줄의 양 끝과 가운데 */
    get spots() { return toys.visible ? [ball.at, rope.p[2], rope.p[9], rope.p[17]] : []; },
    dispose() {
      motion().wantBow = motion().holding = false;
      toys.removeFromParent();
      ball.dispose();
      rope.dispose();
    },
  };
}
