// 강아지와 노는 일: 저절로 하는 몸짓, 하트, 쓰다듬기, 공 물어 오기, 터그 놀이.
// 자세는 acts.js와 motion.js가 만들고, 여기서는 언제 무엇을 할지와 어디로 갈지를 정한다.
import * as THREE from 'three';
import { clamp, during, mix, QUIET, step } from './acts.js';
import { createPetting } from './petting.js';
import { createRunner } from './running.js';
import { makeBall, makeHearts, makeRope, ROPE_BITES, ROPE_ENDS } from './toys.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2, UP = V(0, 1, 0);
const IDLE = ['yawn', 'nose', 'shake', 'nose', 'scratch', 'nose']; // 저절로 하는 차례
const WAIT = [5, 9]; // 몸짓 사이에 쉬는 시간(초)
const ROOM = 2.1; // 공놀이할 때 넓어지는 받침의 배율
const DASH = 0.5; // 들판에서 달리는 힘(0~1). 카메라가 따라오는 빠르기에 맞춘 값이라, 올리면 강아지가 화면 끝으로 밀린다
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param stage { scene, camera, controls, element, dog(), radius(), setWide(0~1), feetZ }
 */
export function createPlay({ scene, camera, controls, element, getDog, getRadius, setWide, redraw }) {
  const ball = makeBall(), rope = makeRope(), hearts = makeHearts(), toys = new THREE.Group(); toys.add(ball.mesh, ball.shade, rope.group); scene.add(toys, hearts.group); toys.visible = false;
  let state = 'idle', t = 0, idle = WAIT[0], turnNo = 0, seed = 0.37, wide = 0, wantWide = 0, burst = null, heartNo = 0, still = false, on = false;
  let shown = 1; // 들판에서 돌아온 뒤 장난감이 나타난 정도(0~1)
  let hand = null;            // 마우스가 잡은 것: { what: 'ball' | 'rope' | 'pet', plane, at, trail }
  let bitten = -1, held = -1; // 줄에서 강아지가 문 마디, 마우스가 잡은 마디
  let petFor = 0, lookedAt = 0, gaze = [0, 0], gazeAt = null, tense = 0, pull = V(), jawWide = 0, snap = 1;
  const petting = createPetting(), spotOn = new THREE.Vector2(); // 쓰다듬기, 화면에서 마우스의 자리
  const ray = new THREE.Raycaster(), motion = () => getDog().motion, unit = () => motion().scale, random = () => (seed = (seed * 9301 + 0.49297) % 1);

  // 화면 기준 방향을 바닥 위의 방향으로
  const side = () => { const r = V(1, 0, 0).applyQuaternion(camera.quaternion); r.y = 0; return r.normalize(); }, near = () => side().cross(UP);
  const spot = (x, z) => { const R = getRadius(), f = getDog().feetZ; return side().multiplyScalar(x * R).addScaledVector(near(), z * R).add(V(0, 0, f)); };
  /** 강아지 기준 자리(처음 자세의 점)가 지금 화면에서 있는 자리 */
  function onBone(name, p, out = V()) { const m = motion(), o = m.names.indexOf(name) * 12, n = m.now; return out.set(n[o] * p.x + n[o + 1] * p.y + n[o + 2] * p.z + n[o + 3], n[o + 4] * p.x + n[o + 5] * p.y + n[o + 6] * p.z + n[o + 7], n[o + 8] * p.x + n[o + 9] * p.y + n[o + 10] * p.z + n[o + 11]); }
  const mouth = (ahead = 0, down = 0) => { const p = getDog().mouth.clone(); p.z += ahead; p.y -= down; return onBone('jaw', p); };

  function place() { // 장난감을 처음 자리에
    const m = unit(); ball.size(0.029 * m); rope.size(m); const b = spot(0.50, 0.52); ball.at.set(b.x, ball.r, b.z); ball.v.set(0, 0, 0); ball.resting = true; ball.mesh.quaternion.setFromEuler(new THREE.Euler(0.5, 0.3, 0.4)); ball.held = false;
    const r = spot(-0.10, 0.70), s = side(); rope.pins.clear(); rope.lay(r.x, r.z, Math.atan2(s.z, s.x) + 0.12);
  }

  // ---- 마우스
  const seen = (e) => { const b = element.getBoundingClientRect(); spotOn.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(spotOn, camera); return ray.ray; };
  function touched(r) {
    if (!on) return null;
    if (toys.visible && ball.mesh.visible && r.distanceToPoint(ball.at) < ball.r * 1.5) return { what: 'ball', at: ball.at.clone() };
    if (toys.visible && state !== 'fetch') { let best = 1, i = -1; rope.p.forEach((p, k) => { const d = r.distanceToPoint(p) / rope.reach(k); if (d < best) { best = d; i = k; } }); if (i >= 0) return { what: 'rope', at: rope.p[i].clone(), i }; }
    if (state === 'idle' && wantPets) { const hit = getDog().touch(r); if (hit) return { what: 'pet', at: hit.over }; }
    return null;
  }
  const wall = at => new THREE.Plane().setFromNormalAndCoplanarPoint(near(), at);
  function down(e) {
    if (e.button || state === 'leave') return; if (state === 'roam') { e.stopImmediatePropagation(); element.setPointerCapture?.(e.pointerId); roaming = true; aim(e, true); return; } const hit = touched(seen(e)); if (!hit) return; e.stopImmediatePropagation(); e.preventDefault(); controls.enabled = false; element.setPointerCapture?.(e.pointerId);
    hand = { ...hit, plane: wall(hit.at), trail: [], id: e.pointerId }; motion().acting = null;
    if (hit.what === 'ball') { ball.held = true; ball.resting = false; state = 'watch'; t = 0; wantWide = 1; }
    if (hit.what === 'rope') { held = Math.abs(hit.i - ROPE_ENDS[0]) < Math.abs(hit.i - ROPE_ENDS[1]) ? ROPE_ENDS[0] : ROPE_ENDS[1]; if (bitten >= 0) held = ROPE_ENDS[bitten < 9 ? 1 : 0]; if (state !== 'tug') { state = 'offer'; t = 0; } }
    move(e);
  }
  function move(e) {
    if (state === 'roam') { element.style.cursor = 'pointer'; if (roaming) aim(e, false); return; }
    const r = seen(e);
    if (!hand) { const now = performance.now(); if (now - lookedAt < 40) return; lookedAt = now; const hit = touched(r); element.style.cursor = hit && hit.what !== 'pet' ? 'grab' : ''; return; }
    if (hand.what === 'pet') return redraw(); element.style.cursor = 'grabbing'; const p = r.intersectPlane(hand.plane, V()); if (!p) return; p.y = Math.max(p.y, hand.what === 'ball' ? ball.r : rope.r);
    hand.at = p; hand.trail.push([performance.now(), p.clone()]); if (hand.trail.length > 12) hand.trail.shift(); redraw();
  }
  function up() {
    roaming = false; if (!hand) return; const { what, trail } = hand; hand = null; controls.enabled = true; element.style.cursor = '';
    if (what === 'ball') throwBall(trail); if (what === 'rope') { rope.pins.delete(held); held = -1; if (state === 'tug') { state = 'won'; t = 0; } else { state = 'home'; t = 0; tidy = 1; } }
  }
  /** 마우스가 움직이던 쪽으로 던진다. 위로 올리면 높이 뜨면서 멀리 간다 */
  function throwBall(trail) {
    ball.held = false; ball.resting = false; const u = unit(), now = performance.now(), last = trail.at(-1), first = trail.find(([at]) => now - at < 130) ?? trail[0]; const v = V(); if (last && first && last[0] > first[0]) v.copy(last[1]).sub(first[1]).multiplyScalar(1000 / (last[0] - first[0]));
    const s = side(), n = near(), x = clamp(v.dot(s), -1.5 * u, 1.5 * u), y = clamp(v.y, 0, 1.6 * u); ball.v.copy(s).multiplyScalar(x * 0.75).addScaledVector(n, -y * 0.55).add(V(0, 0.45 * u + y * 0.75, 0)); state = Math.hypot(x, y) < 0.12 * u ? 'home' : 'fetch'; t = 0; phase = 'chase';
  }
  let phase = 'chase', tidy = 0, entrance = null, wantToys = false, wantPets = false, tall = 0, roaming = false, onAim = () => {};
  const listen = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]; for (const [n, f] of listen) element.addEventListener(n, f, { capture: true });

  // ---- 강아지 움직이기
  const runner = createRunner(motion);
  /** 목표 쪽으로 돌면서 걷거나 달린다. 다 왔으면 true. yaw를 주면 도착해서 그쪽을 본다 */
  function go(x, z, dt, how) { motion().roams = true; return runner.go(x, z, dt, how); }
  function look(P, at, dt, strength = 1) { // 고개로 바라본다
    let y = 0, x = 0; if (at) { const m = motion(), h = onBone('head', m.rest.head), dx = at.x - h.x, dz = at.z - h.z, a = turnTo(m.at.yaw, Math.atan2(dx, dz)); y = clamp(a / Math.PI * 180, -78, 78) * strength; x = clamp(-Math.atan2(at.y - h.y, Math.hypot(dx, dz)) / Math.PI * 180, -28, 24) * strength; }
    const k = 1 - Math.exp(-dt * 7); gaze[0] += (x - gaze[0]) * k; gaze[1] += (y - gaze[1]) * k; P.turn('neck1', gaze[0] * 0.3, gaze[1] * 0.28); P.turn('neck2', gaze[0] * 0.25, gaze[1] * 0.32); P.turn('head', gaze[0] * 0.35, gaze[1] * 0.36);
  }

  // 들판: 누른 곳으로 달려간다. 누른 채 움직이면 계속 따라온다
  const goal = { x: 0, z: 0, on: false, far: false }, FLOOR = new THREE.Plane(UP, 0);
  function aim(e, isNew) {
    const p = seen(e).intersectPlane(FLOOR, V()), m = motion(), u = m.scale; if (!p) return; const dx = p.x - m.at.x, dz = p.z - m.at.z, d = Math.hypot(dx, dz), k = Math.min(1, 7 * u / (d || 1)); // 먼 땅을 눌러도 너무 멀리 가지 않게
    goal.x = m.at.x + dx * k; goal.z = m.at.z + dz * k; goal.on = true; if (isNew || !goal.far) goal.far = d > 0.5 * u; if (isNew) onAim(goal.x, goal.z);
  }
  function roamStep(dt) {
    const m = motion(); m.dash = DASH; if (goal.on) { m.acting = null; idle = WAIT[0]; if (go(goal.x, goal.z, dt, { fast: goal.far, stop: 0.05 }) && !roaming) goal.on = false; return; }
    if (m.acting) return; idle -= dt; if (idle <= 0) { m.play(IDLE[turnNo++ % IDLE.length]); idle = mix(...WAIT, random()); }
  }

  /** motion.js가 매 장면 부른다 */
  function pose(P, dt) {
    if (!motion().acting) { const m = motion(); m.facing = turnTo(m.at.yaw, Math.atan2(camera.position.x - m.at.x, camera.position.z - m.at.z)); m.toward = m.facing < 0 ? -1 : 1; } // 몸짓을 하며 얼굴을 돌릴 때는 보는 사람 쪽으로
    const m = motion(), u = m.scale; t += dt; gazeAt = null; let holding = false, wantJaw = 0;
    petting.pose(P, dt, m.time); if (petting.glad > 0.5 && petting.fast > 0.05) petFor += dt; else petFor = Math.max(0, petFor - dt * 2);
    if (petFor > 0.9 && Math.floor(petFor / 0.62) > Math.floor((petFor - dt) / 0.62)) heart(1);
    if (state === 'enter') { const was = entrance.landed, done = entrance.pose(P, dt); if (!was && entrance.landed) heart(8, 0.05); if (done) { entrance.dispose(); entrance = null; m.at.x = m.at.z = m.at.yaw = 0; m.roams = false; state = 'idle'; t = 0; toys.visible = wantToys; } }
    if (state === 'roam') roamStep(dt);
    if (state === 'leave') go(m.at.x, m.at.z, dt, { stop: 1, yaw: 0 }); // 제자리에서 앞으로 돌아선다
    if (state === 'watch') gazeAt = ball.at;
    if (state === 'fetch') {
      const reach = m.reachZ, dx = ball.at.x - m.at.x, dz = ball.at.z - m.at.z, d = Math.hypot(dx, dz) || 1;
      if (phase === 'chase') { gazeAt = d > 0.5 * u ? ball.at : null; m.wantBow = false; const slow = Math.hypot(ball.v.x, ball.v.z) < 0.35 * u && ball.at.y < ball.r * 1.6; if (t > 0.18 && go(ball.at.x - dx / d * reach, ball.at.z - dz / d * reach, dt, { fast: true, stop: 0.02, yaw: Math.atan2(dx, dz) }) && slow) phase = 'bite'; }
      else if (phase === 'bite') { m.wantBow = true; wantJaw = m.bow > 0.4 ? 20 : 0; ball.v.multiplyScalar(0.8); if (m.bow >= 1) { ball.held = true; phase = 'bring'; t = 0; } }
      else if (phase === 'bring') { holding = true; m.wantBow = false; if (t > 0.12 && go(0, 0, dt, { fast: true, stop: 0.03, yaw: 0 })) { phase = 'drop'; t = 0; } if (Math.hypot(m.at.x, m.at.z) < 0.35 * u) wantWide = 0; }
      else if (phase === 'drop') { holding = m.bow < 0.97; m.wantBow = t < 0.75; if (!holding && ball.held) { ball.held = false; ball.resting = false; const s = spot(0.50, 0.52).sub(ball.at); s.y = 0; ball.v.copy(s).multiplyScalar(1.9); } if (t > 1.0) { state = 'idle'; t = 0; idle = WAIT[1]; m.play('joy'); heart(3, 0.12); } }
      if (holding && ball.held) wantJaw = 17;
    }
    if (state === 'offer') {
      const end = rope.p[held === ROPE_ENDS[0] ? ROPE_ENDS[1] : ROPE_ENDS[0]], lip = mouth(); let best = 9; rope.p.forEach((p, i) => { if (Math.abs(i - held) >= 9) best = Math.min(best, p.distanceTo(lip)); }); gazeAt = hand ? hand.at : end; const close = hand ? hand.at.distanceTo(lip) : 9; best = Math.min(best, close * 0.8); // 쥔 손을 입에 가져다 대도 반대쪽을 문다
      const near = 1 - step(0.15 * u, 0.32 * u, best); wantJaw = 20 * near; P.excited = near; P.turn('neck1', 5 * near); P.z += 0.020 * near;
      if (best < 0.14 * u && jawWide > 8) { bitten = ROPE_BITES[held === ROPE_ENDS[0] ? 1 : 0]; snap = 0; state = 'tug'; t = 0; pull.set(0, 0, 0); tense = 0; }
    }
    if (state === 'tug' || state === 'won') { holding = true; wantJaw = 5; }
    if (state === 'tug' && hand) { // 버티며 뒤로 당기고, 몇 번씩 고개를 턴다
      const lip = mouth(), long = rope.long * Math.abs(held - bitten) / ROPE_ENDS[1], d = hand.at.clone().sub(lip), flat = Math.hypot(d.x, d.z), tight = step(0.70 * long, 0.94 * long, d.length()); tense += (tight - tense) * (1 - Math.exp(-dt * 9)); const k = tense, beat = t % 2.3, jerk = during(0.7, 0.8, 1.45, 1.6, beat) * k, heave = Math.sin(TAU * 1.3 * t) * k;
      const want = Math.atan2(hand.at.x - m.at.x, hand.at.z - m.at.z), off = clamp(turnTo(0, want), -1.15, 1.15); m.at.yaw += turnTo(m.at.yaw, off) * (1 - Math.exp(-dt * 3.2)); m.roams = true;
      const over = d.length() - long * 0.96, dir = V(d.x / (flat || 1), 0, d.z / (flat || 1)); pull.addScaledVector(dir, over * dt * (over > 0 ? 4 : 2.6)).addScaledVector(dir, -(0.05 * k * u + jerk * 0.05 * u) * dt); pull.clampLength(0, 0.17 * u); m.at.x += (pull.x - m.at.x) * Math.min(1, dt * 10); m.at.z += (pull.z - m.at.z) * Math.min(1, dt * 10);
      P.z -= (0.030 + 0.010 * heave) * k; P.y -= 0.026 * k; P.turn('pelvis', 5 * k + 1.5 * heave); P.turn('neck1', 15 * k); P.turn('neck2', 6 * k, 0, 0); P.turn('head', -13 * k + 3 * heave, 15 * jerk * Math.sin(TAU * 4.2 * t), 9 * jerk * Math.sin(TAU * 4.2 * t + 0.8)); P.turn('neck1', 0, 6 * jerk * Math.sin(TAU * 4.2 * t - 0.4)); P.feet.fL.z += 0.026 * k; P.feet.fR.z += 0.020 * k; P.feet.hL.z -= 0.010 * k; P.feet.hR.z -= 0.004 * k; P.excited = 0.9; P.flap[0] -= 5 * k; P.flap[1] -= 5 * k; gazeAt = null;
    }
    if (state === 'won') { // 줄을 물고 신나게 턴 다음 내려놓는다
      const k = during(0.1, 0.3, 1.15, 1.4, t), w = Math.sin(TAU * 3 * t); P.turn('neck1', -4 * k, 12 * k * w); P.turn('neck2', -2 * k, 10 * k * Math.sin(TAU * 3 * t - 0.5)); P.turn('head', 0, 14 * k * Math.sin(TAU * 3 * t - 0.9), 10 * k * w); P.excited = 1; m.wantBow = t > 1.5 && t < 2.25;
      if (t > 1.5 && m.bow > 0.9 && bitten >= 0) { rope.pins.delete(bitten); bitten = -1; } if (bitten < 0) { holding = false; wantJaw = 0; } if (t > 2.5) { tidy = 1; state = 'home'; t = 0; m.play('joy'); heart(3, 0.12); }
    }
    if (state === 'home') { if (go(0, 0, dt, { yaw: 0, stop: 0.012 })) { m.roams = false; state = 'idle'; t = 0; idle = WAIT[1]; } wantWide = 0; m.wantBow = false; }
    if (state === 'idle') { if (m.at.x || m.at.z || Math.abs(m.at.yaw) > 0) { const k = Math.exp(-dt * 6); m.at.x *= k; m.at.z *= k; m.at.yaw *= k; if (Math.abs(m.at.yaw) + Math.abs(m.at.x) + Math.abs(m.at.z) < 0.002) { m.at.x = m.at.z = m.at.yaw = 0; m.roams = false; } } if (!m.acting && !m.action && !hand && petting.glad === 0) { idle -= dt; if (idle <= 0 && !still) { m.play(IDLE[turnNo++ % IDLE.length]); idle = mix(...WAIT, random()); } } }
    look(P, gazeAt, dt, m.wantBow ? 0 : 1); jawWide += (wantJaw - jawWide) * (1 - Math.exp(-dt * 16)); P.jaw += jawWide; m.holding = holding || state === 'offer' || state === 'tug' || wantJaw > 0;
    runner.settle(); if (state === 'idle' && m.walk === 0) m.glide = 1; // 받침 위에서 제자리걸음을 할 때는 발을 다 내딛는다
    if (burst && (burst.wait -= dt) <= 0) { drop(); burst.wait = 0.11; if (--burst.n <= 0) burst = null; }
  }
  /** 손 밑의 털을 누른다. 강아지가 움직여도 손은 화면의 그 자리에 있으므로 매 장면 다시 찾는다 */
  function stroke(dt) {
    const rubbing = hand?.what === 'pet'; if (rubbing) ray.setFromCamera(spotOn, camera); const hit = rubbing ? getDog().touch(ray.ray) : null; petting.feel(hit, rubbing ? ray.ray.intersectPlane(hand.plane, V()) ?? hand.plane.coplanarPoint(V()) : null, dt, unit());
    getDog().press(hit && { at: hit.at, normal: hit.normal, rub: petting.rub }, dt);
  }
  /** 장난감이 놓인 자리에서 커지며 나타난다 */
  function showUp(dt) {
    if (shown >= 1) return; shown = Math.min(1, shown + dt / 0.35); const k = Math.max(0.001, step(0, 1, shown)), c = rope.p.reduce((sum, p) => sum.add(p), V()).divideScalar(rope.p.length).setY(0);
    ball.mesh.scale.setScalar(ball.r * k); ball.shade.scale.multiplyScalar(k); rope.group.scale.setScalar(k); rope.group.position.copy(c).multiplyScalar(1 - k);
  }
  function heart(n, wait = 0) { burst = { n, wait }; }
  function drop() { const m = motion(), u = m.scale, i = heartNo++, h = onBone('head', V(0, m.rest.head.y + 0.05 * u, m.rest.head.z)), a = ((i * 0.618) % 1 - 0.5); hearts.pop(h.addScaledVector(side(), a * 0.26 * u).add(V(0, ((i * 0.37) % 1) * 0.03 * u, 0)), (0.0125 + 0.007 * ((i * 0.71) % 1)) * u, i); }

  return {
    onBone,
    attach() { const m = motion(); m.extra = pose; m.panting = true; place(); on = true; },
    /** 치수가 바뀌었을 때 */
    refit() { if (on && state === 'idle') place(); },
    /** 화면을 그리기 전에. 강아지 자세가 정해진 뒤 물건을 붙인다 */
    update(dt) {
      tall = clamp(tall + (getDog().motion.acting === 'joy' ? dt / 0.35 : -dt / 0.6)); // 일어서서 뛸 때 머리가 잘리지 않게 조금 물러선다
      if (dt <= 0) showUp(0); if (!on || dt <= 0) return; const m = motion(), u = m.scale; wide += (wantWide - wide) * (1 - Math.exp(-dt * 3.2)); if (Math.abs(wantWide - wide) < 0.002) wide = wantWide; setWide(step(0, 1, wide)); stroke(dt);
      if (hand?.what === 'ball') { const k = 1 - Math.exp(-dt * 22); ball.at.lerp(hand.at, k); } else if (state === 'fetch' && ball.held) ball.at.copy(mouth(0.017 * u, 0.004 * u)); else ball.fly(dt, getRadius() * ROOM * 0.86, u);
      if (bitten >= 0) { snap = Math.min(1, snap + dt / 0.22); const lip = mouth(-0.010 * u, -0.002 * u); rope.pins.set(bitten, snap < 1 ? rope.p[bitten].clone().lerp(lip, snap * snap) : lip); } if (held >= 0 && hand) { const goal = hand.at.clone(); if (bitten >= 0) { const lip = rope.pins.get(bitten), long = Math.abs(held - bitten) / ROPE_ENDS[1] * rope.long * 1.02, d = goal.clone().sub(lip); if (d.length() > long) goal.copy(lip).addScaledVector(d, long / d.length()); } const now = rope.pins.get(held) ?? rope.p[held].clone(); rope.pins.set(held, now.lerp(goal, 1 - Math.exp(-dt * 26))); }
      rope.solid = bitten >= 0 ? [[mouth(-0.034 * u, -0.004 * u), 0.021 * u], [onBone('head', m.rest.head), 0.058 * u], [onBone('neck1', m.rest.neck1), 0.062 * u]] : []; // 문 줄 끝의 공이 얼굴과 목으로 파고들지 않게
      if (rope.pins.size || state !== 'idle' || t < 2) rope.move(dt, u); if (tidy > 0 && !rope.pins.size) { rope.tidy(1 - Math.exp(-dt * 5)); tidy -= dt / 2.2; } ball.draw(); rope.draw(); showUp(dt); hearts.move(dt, camera);
    },
    /** 강아지와 노는 화면인지. 상품 창처럼 옷을 돌려 보는 화면에서는 끈다. 거기서는 강아지를 끌면 돌아간다 */
    showToys(yes, pets = yes) { wantToys = yes; wantPets = pets; if (state !== 'enter') toys.visible = yes; },
    /** 돌던 사진을 뛰어넘으며 나온다 */
    enter(next) { entrance?.dispose(); entrance = next; state = 'enter'; toys.visible = false; motion().acting = null; },
    get busy() { return state !== 'idle' || Boolean(hand); },
    /** 장바구니에 담았을 때 */
    cheer() { if (state !== 'idle') return; motion().play('joy'); heart(14, 0.15); },
    /** 옷 사이즈나 먹거리 판정에 맞는 몸짓. 하트는 좋은 결과에만 띄운다 */
    react(name) { if (state !== 'idle' || !QUIET.has(name)) return; motion().play(name); if (name === 'spin') heart(6, 0.3); },
    setStill(yes) { still = yes; },
    /** 장난감이 놓인 자리(시험용) */
    spots: () => ({ ball: ball.at.clone(), rope: rope.p.map(p => p.clone()), head: onBone('head', V(0, motion().rest.head.y + 0.018 * unit(), motion().rest.head.z + 0.022 * unit())), on: (name, x, y, z) => onBone(name, motion().rest[name].clone().add(V(x, y, z).multiplyScalar(unit()))) }),
    get back() { return Math.max(entrance?.back ?? 0, step(0, 1, tall)); },
    /** 들판에서 뛰어다니기를 켜고 끈다. onMark(x, z) = 땅을 눌렀을 때 */
    roam(yes, onMark = () => {}) {
      const m = motion(); entrance?.dispose(); entrance = null; hand = null; controls.enabled = !yes; rope.pins.clear(); bitten = held = -1; ball.held = false; m.acting = m.action = null; m.wantBow = m.wantRun = false; m.dash = m.steer = m.push = 0; m.glide = 1; m.hidden = false; wide = wantWide = 0; setWide(0);
      goal.on = roaming = false; onAim = onMark; toys.visible = !yes && wantToys; element.style.cursor = ''; idle = WAIT[0]; t = 0; state = yes ? 'roam' : 'idle'; m.at.x = m.at.z = m.at.yaw = 0; m.roams = yes; if (!yes) return place(); m.at.x = -2.3 * m.scale; m.at.yaw = 1.45; goal.x = goal.z = 0; goal.on = goal.far = true; // 왼쪽에서 뛰어 들어온다
    },
    /** 들판에서 돌아가기 시작한다. 강아지가 그 자리에서 앞을 보고 선다 */
    leave() { goal.on = roaming = false; element.style.cursor = ''; motion().acting = null; state = 'leave'; },
    /** 다 돌아왔을 때 장난감을 갑자기 놓지 않고 커지며 나타나게 한다 */
    bringToys() { shown = 0; motion().first = true; }, // first = 털이 들판의 자리에서 끌려오지 않게
    get wide() { return step(0, 1, wide); }, ROOM,
    /** 강아지 말고 지금 화면에 나와 있는 것들의 자리와 반지름을 알려 준다. 화면을 얼마나 넓게 그릴지 정할 때 쓴다 */
    eachThing(add) {
      for (const heart of hearts.group.children) add(heart.position, heart.scale.x * 1.3);
      if (toys.visible) { add(ball.at, ball.r); for (const p of rope.p) add(p, rope.fist); }
      entrance?.eachCorner(add);
    },
    dispose() { for (const [n, f] of listen) element.removeEventListener(n, f, { capture: true }); ball.dispose(); rope.dispose(); hearts.dispose(); },
  };
}
