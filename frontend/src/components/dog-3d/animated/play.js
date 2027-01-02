// 강아지와 노는 일: 저절로 하는 몸짓, 하트, 쓰다듬기, 들판에서 누른 곳으로 뛰어가기. 들판에서 장난감으로 하는 놀이는 games.js가 맡는다.
// 자세는 acts.js와 motion.js가 만들고, 여기서는 언제 무엇을 할지와 어디로 갈지를 정한다.
import * as THREE from 'three';
import { clamp, mix, QUIET, step } from './acts.js';
import { createPetting } from './petting.js';
import { createRunner } from './running.js';
import { makeHearts } from './toys.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const IDLE = ['yawn', 'nose', 'shake', 'nose', 'scratch', 'nose']; // 저절로 하는 차례
const WAIT = [5, 9]; // 몸짓 사이에 쉬는 시간(초)
const DASH = 0.5; // 들판에서 달리는 힘(0~1). 카메라가 따라오는 빠르기에 맞춘 값이라, 올리면 강아지가 화면 끝으로 밀린다
const AHEAD = 0.9, COAST = 0.45; // 키로 달릴 때 목표를 두는 앞의 거리, 키를 뗀 뒤 멈출 때까지 가는 거리(m, 보통 강아지)
const GRIP = { mouse: 10, touch: 24 }; // 장난감에서 이만큼(px) 벗어나 눌러도 잡힌다. 손가락은 더 넉넉하게
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** @param stage { scene, camera, controls, element, getDog(), redraw() } */
export function createPlay({ scene, camera, controls, element, getDog, redraw }) {
  const hearts = makeHearts(); scene.add(hearts.group);
  let state = 'idle', idle = WAIT[0], turnNo = 0, seed = 0.37, burst = null, heartNo = 0, still = false, on = false, isShow = false;
  let hand = null; // 강아지를 만지는 동안 손이 움직이는, 화면과 나란한 벽
  let games = null, toy = null; // 들판의 장난감 놀이(games.js), 장난감을 쥔 손 { id, wall(손이 움직이는 벽) }
  let steer = null, isSteered = false; // 산책 모임에서 키보드로 가는 방향을 알려 주는 것({ heading() }), 지금 키를 누르고 있는지
  let service = null; // 서비스를 보여 주는 장면(services.js). 처음 보여 줄 때 만든다
  let petFor = 0, meal = null; // meal = 받침 위에서 음식 먹기(meal.js). 처음 먹일 때 만든다
  const petting = createPetting(), spotOn = new THREE.Vector2(); // 쓰다듬기, 화면에서 마우스의 자리
  const ray = new THREE.Raycaster(), motion = () => getDog().motion, random = () => (seed = (seed * 9301 + 0.49297) % 1);

  // 화면 기준 방향을 바닥 위의 방향으로
  const side = () => { const r = V(1, 0, 0).applyQuaternion(camera.quaternion); r.y = 0; return r.normalize(); }, near = () => side().cross(UP);
  /** 강아지 기준 자리(처음 자세의 점)가 지금 화면에서 있는 자리 */
  function onBone(name, p, out = V()) { const m = motion(), o = m.names.indexOf(name) * 12, n = m.now; return out.set(n[o] * p.x + n[o + 1] * p.y + n[o + 2] * p.z + n[o + 3], n[o + 4] * p.x + n[o + 5] * p.y + n[o + 6] * p.z + n[o + 7], n[o + 8] * p.x + n[o + 9] * p.y + n[o + 10] * p.z + n[o + 11]); }

  const mouth = (ahead = 0, down = 0) => { const p = getDog().mouth.clone(); p.z += ahead; p.y -= down; return onBone('jaw', p); };

  // ---- 마우스
  const seen = (e) => { const b = element.getBoundingClientRect(); spotOn.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(spotOn, camera); return ray.ray; };
  /** 화면에서 px만큼인 길이가 그 점이 있는 깊이에서는 몇 m인지 */
  const lengthAt = (p, px) => 2 * px * -p.clone().applyMatrix4(camera.matrixWorldInverse).z / (camera.projectionMatrix.elements[5] * element.clientHeight);
  const toyAt = (e) => games?.touched(seen(e), (p) => lengthAt(p, e.pointerType === 'touch' ? GRIP.touch : GRIP.mouse)) ?? null;
  const wall = at => new THREE.Plane().setFromNormalAndCoplanarPoint(near(), at);
  function down(e) {
    if (e.button || state === 'leave' || meal?.isOn) return; if (state === 'roam') { if (steer) return; e.stopImmediatePropagation(); if (toy) return; element.setPointerCapture?.(e.pointerId); const hit = toyAt(e); if (hit) { toy = { id: e.pointerId, wall: wall(hit.at) }; goal.on = roaming = false; games.grab(hit); element.style.cursor = 'grabbing'; } else { roaming = true; aim(e, true); } return; } if (!on || state !== 'idle' || !wantPets) return; const hit = getDog().touch(seen(e)); if (!hit) return; e.stopImmediatePropagation(); e.preventDefault(); controls.enabled = false; element.setPointerCapture?.(e.pointerId);
    hand = wall(hit.over); motion().acting = null; redraw();
  }
  function move(e) {
    if (toy) { const at = e.pointerId === toy.id && seen(e).intersectPlane(toy.wall, V()); if (at) games.drag(at); return; }
    if (state === 'roam') { if (steer) return; element.style.cursor = !roaming && toyAt(e) ? 'grab' : 'pointer'; if (roaming) aim(e, false); return; }
    if (hand) { seen(e); redraw(); }
  }
  function up(e) { if (toy) { if (e.pointerId === toy.id) { toy = null; games.release(); element.style.cursor = ''; } return; } roaming = false; if (!hand) return; hand = null; controls.enabled = true; }
  let entrance = null, wantPets = false, tall = 0, roaming = false, onAim = () => {};
  const listen = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]; for (const [n, f] of listen) element.addEventListener(n, f, { capture: true });

  // ---- 강아지 움직이기
  const runner = createRunner(motion);
  /** 목표 쪽으로 돌면서 걷거나 달린다. 다 왔으면 true. yaw를 주면 도착해서 그쪽을 본다 */
  function go(x, z, dt, how) { motion().roams = true; return runner.go(x, z, dt, how); }

  // 들판: 누른 곳으로 달려간다. 누른 채 움직이면 계속 따라온다
  const goal = { x: 0, z: 0, on: false, far: false }, FLOOR = new THREE.Plane(UP, 0);
  function aim(e, isNew) {
    const p = seen(e).intersectPlane(FLOOR, V()), m = motion(), u = m.scale; if (!p) return; const dx = p.x - m.at.x, dz = p.z - m.at.z, d = Math.hypot(dx, dz), k = Math.min(1, 7 * u / (d || 1)); // 먼 땅을 눌러도 너무 멀리 가지 않게
    goal.x = m.at.x + dx * k; goal.z = m.at.z + dz * k; if (isNew) onAim(goal.x, goal.z);
    if (games?.isPlaying) return games.bringTo(goal.x, goal.z); goal.on = true; if (isNew || !goal.far) goal.far = d > 0.5 * u;
  }
  /** 키로 가는 쪽(라디안)을 향해 달린다. 키를 떼면(null) 달리던 힘만큼만 더 가서 선다 */
  function follow(yaw) {
    if (yaw === null && !isSteered) return; isSteered = yaw !== null; const { at, scale } = motion(), way = yaw ?? at.yaw, far = (isSteered ? AHEAD : COAST) * scale;
    goal.x = at.x + Math.sin(way) * far; goal.z = at.z + Math.cos(way) * far; goal.on = goal.far = true;
  }
  function roamStep(P, dt) {
    const m = motion(); m.dash = DASH; follow(steer?.heading() ?? null); if (steer?.pastime(P, dt, goal.on)) { idle = WAIT[0]; return; } if (games?.isPlaying) { idle = WAIT[1]; return; } if (goal.on) { m.acting = null; idle = WAIT[0]; if (go(goal.x, goal.z, dt, { fast: goal.far, stop: 0.05 }) && !roaming) goal.on = false; return; }
    if (m.acting) return; games?.keepNear(dt); idle -= dt; if (idle <= 0) { m.play(IDLE[turnNo++ % IDLE.length]); idle = mix(...WAIT, random()); }
  }

  /** motion.js가 매 장면 부른다 */
  function pose(P, dt) {
    if (!motion().acting) { const m = motion(); m.facing = turnTo(m.at.yaw, Math.atan2(camera.position.x - m.at.x, camera.position.z - m.at.z)); m.toward = m.facing < 0 ? -1 : 1; } // 몸짓을 하며 얼굴을 돌릴 때는 보는 사람 쪽으로
    const m = motion();
    petting.pose(P, dt, m.time); if (petting.glad > 0.5 && petting.fast > 0.05) petFor += dt; else petFor = Math.max(0, petFor - dt * 2);
    if (petFor > 0.9 && Math.floor(petFor / 0.62) > Math.floor((petFor - dt) / 0.62)) heart(1);
    if (state === 'enter') { const was = entrance.landed, done = entrance.pose(P, dt); if (!was && entrance.landed) heart(8, 0.05); if (done) { entrance.dispose(); entrance = null; m.at.x = m.at.z = m.at.yaw = 0; m.roams = false; state = 'idle'; } }
    if (state === 'roam') roamStep(P, dt);
    games?.pose(P, dt); meal?.pose(P, dt); if (meal?.isOn || service?.isOn) idle = WAIT[1]; service?.pose(P, dt);
    if (state === 'leave') go(m.at.x, m.at.z, dt, { stop: 1, yaw: 0 }); // 제자리에서 앞으로 돌아선다
    if (state === 'idle') { if (m.at.x || m.at.z || Math.abs(m.at.yaw) > 0) { const k = Math.exp(-dt * 6); m.at.x *= k; m.at.z *= k; m.at.yaw *= k; if (Math.abs(m.at.yaw) + Math.abs(m.at.x) + Math.abs(m.at.z) < 0.002) { m.at.x = m.at.z = m.at.yaw = 0; m.roams = false; } } if (isShow) idle = WAIT[0]; else if (!m.acting && !m.action && !hand && petting.glad === 0) { idle -= dt; if (idle <= 0 && !still) { m.play(IDLE[turnNo++ % IDLE.length]); idle = mix(...WAIT, random()); } } }
    runner.settle(); service?.stride(); if (state === 'idle' && m.walk === 0) m.glide = 1; // 받침 위에서 제자리걸음을 할 때는 발을 다 내딛는다
    if (burst && (burst.wait -= dt) <= 0) { drop(); burst.wait = 0.11; if (--burst.n <= 0) burst = null; }
  }
  /** 손 밑의 털을 누른다. 강아지가 움직여도 손은 화면의 그 자리에 있으므로 매 장면 다시 찾는다 */
  function stroke(dt) {
    const rubbing = Boolean(hand); if (rubbing) ray.setFromCamera(spotOn, camera); const hit = rubbing ? getDog().touch(ray.ray) : null; petting.feel(hit, rubbing ? ray.ray.intersectPlane(hand, V()) ?? hand.coplanarPoint(V()) : null, dt, motion().scale);
    getDog().press(hit && { at: hit.at, normal: hit.normal, rub: petting.rub }, dt);
  }
  function heart(n, wait = 0) { burst = { n, wait }; }
  function drop() { const m = motion(), u = m.scale, i = heartNo++, h = onBone('head', V(0, m.rest.head.y + 0.05 * u, m.rest.head.z)), a = ((i * 0.618) % 1 - 0.5); hearts.pop(h.addScaledVector(side(), a * 0.26 * u).add(V(0, ((i * 0.37) % 1) * 0.03 * u, 0)), (0.0125 + 0.007 * ((i * 0.71) % 1)) * u, i); }

  return {
    onBone, mouth, go, heart, axes: () => ({ side: side(), near: near() }),
    attach() { const m = motion(); m.extra = pose; m.panting = true; on = true; },
    /** 화면을 그리기 전에. 강아지 자세가 정해진 뒤 하트를 움직인다 */
    update(dt) {
      tall = clamp(tall + (getDog().motion.acting === 'joy' ? dt / 0.35 : -dt / 0.6)); // 일어서서 뛸 때 머리가 잘리지 않게 조금 물러선다
      if (!on || dt <= 0) return; stroke(dt); games?.update(dt); meal?.update(dt); service?.update(dt); hearts.move(dt, camera);
    },
    /** 강아지를 끌면 쓰다듬을지. 상품 창처럼 옷을 돌려 보는 화면에서는 끈다. 거기서는 강아지를 끌면 돌아간다 */
    letPet(yes) { wantPets = yes; },
    /** 돌던 사진을 뛰어넘으며 나온다 */
    enter(next) { entrance?.dispose(); entrance = next; state = 'enter'; motion().acting = null; },
    /** 장바구니에 담았을 때 */
    cheer() { if (state !== 'idle') return; meal?.stop(); motion().play('joy'); heart(14, 0.15); },
    /** 옷 사이즈나 먹거리 판정에 맞는 몸짓. 하트는 좋은 결과에만 띄운다 */
    react(name) { if (state !== 'idle' || !QUIET.has(name)) return; meal?.stop(); motion().play(name); if (name === 'spin') heart(6, 0.3); },
    /** 음식을 앞에 떨어뜨려 냄새를 맡고 먹게 한다. create = createMeal(meal.js). 다 먹거나 그만두면 끝난다 */
    feed(create, look, reaction) { if (state !== 'idle') return Promise.resolve(); hand = null; controls.enabled = true; meal ??= create({ scene, motion, mouth, onHearts: heart }); return meal.serve(look, reaction); },
    stopFeeding() { meal?.stop(); },
    /** 서비스 장면을 보여 준다. create = createServices(services.js)로 만드는 함수. name이 null이면 치운다 */
    showService(create, name) { if (name && state !== 'idle') return; if (name) { meal?.stop(); service ??= create(); } service?.show(name); },
    /** 하트와 서비스 장면의 소품들. 그릴 준비를 미리 할 때 쓴다 */
    *sceneSamples(create) { yield hearts.sample(); yield* (service ??= create()).samples(); },
    /** 서비스를 차례로 보여 주는 동안인지. 이때는 저절로 하품하거나 긁지 않는다 */
    get isShow() { return isShow; },
    setShow(yes) { isShow = yes; },
    /** 하던 몸짓이 없이 가만히 서 있는지 */
    get isCalm() { const m = motion(); return state === 'idle' && !m.acting && !m.action && !hand && !meal?.isOn; },
    setStill(yes) { still = yes; if (yes) { meal?.dispose(); meal = null; } },
    get back() { return Math.max(entrance?.back ?? 0, step(0, 1, tall)); },
    /** 들판에서 뛰어다니기를 켜고 끈다. onMark(x, z) = 땅을 눌렀을 때, toys = 장난감 놀이(games.js). 없으면 뛰어다니기만 한다. way = 산책 모임의 조종 { heading(): 키로 가는 쪽(라디안)이나 null, spot: 처음 서는 자리, pastime(P, dt, 사용자가 움직이는지): 다른 강아지와 놀거나 놀다가 일어나는 중이면 자세를 만들고 true }. 주면 땅을 눌러 뛰는 일도 way가 runTo로 시킨다 */
    roam(yes, onMark = () => {}, toys = null, way = null) {
      const m = motion(); entrance?.dispose(); entrance = null; meal?.dispose(); meal = null; hand = toy = null; games = toys; steer = way; isSteered = false; controls.enabled = !yes; m.acting = m.action = null; m.wantRun = false; m.dash = m.steer = m.push = 0; m.glide = 1; m.hidden = false;
      goal.on = roaming = false; onAim = onMark; element.style.cursor = ''; idle = WAIT[0]; state = yes ? 'roam' : 'idle'; m.at.x = m.at.z = m.at.yaw = 0; m.roams = yes; if (!yes) { m.first = true; return; } const { x, z } = way?.spot ?? { x: 0, z: 0 }; m.at.x = x - 2.3 * m.scale; m.at.z = z; m.at.yaw = 1.45; goal.x = x; goal.z = z; goal.on = goal.far = true; // 왼쪽에서 뛰어 들어온다
    },
    /** 사용자가 움직이게 하고 있지 않은지 */
    get isStill() { return !goal.on; },
    /** 화면에서 누른 땅으로 뛰어간다 */
    runTo(e) { if (state === 'roam') aim(e, true); },
    /** 강아지를 (dx, dz)만큼 옮긴다. 가던 곳도 함께 옮긴다 */
    shift(dx, dz) { const { at } = motion(); at.x += dx; at.z += dz; goal.x += dx; goal.z += dz; },
    /** 들판에서 돌아가기 시작한다. 강아지가 그 자리에서 앞을 보고 선다 */
    leave() { goal.on = roaming = false; toy = null; games?.stop(); element.style.cursor = ''; motion().acting = null; state = 'leave'; },
    /** 강아지 말고 지금 화면에 나와 있는 것들의 자리와 반지름을 알려 준다. 화면을 얼마나 넓게 그릴지 정할 때 쓴다 */
    eachThing(add) {
      for (const heart of hearts.group.children) add(heart.position, heart.scale.x * 1.3);
      entrance?.eachCorner(add);
      meal?.eachThing(add);
      service?.eachThing(add);
    },
    dispose() { for (const [n, f] of listen) element.removeEventListener(n, f, { capture: true }); hearts.dispose(); meal?.dispose(); service?.dispose(); },
  };
}
