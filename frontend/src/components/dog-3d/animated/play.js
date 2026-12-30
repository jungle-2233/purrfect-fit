// 강아지와 노는 일: 저절로 하는 몸짓, 하트, 쓰다듬기, 사진을 뛰어넘는 등장. 들판에서만 하는 놀이는 games.js가 맡는다.
// 자세는 acts.js와 motion.js가 만들고, 여기서는 언제 무엇을 할지를 정한다.
import * as THREE from "three";
import { clamp, mix, QUIET, step } from "./acts.js";
import { createPetting } from "./petting.js";
import { makeHearts } from "./toys.js";

const UP = new THREE.Vector3(0, 1, 0), FLOOR = new THREE.Plane(UP, 0);
const IDLE = ["yawn", "nose", "shake", "nose", "scratch", "nose"]; // 저절로 하는 차례
const WAIT = [5, 9]; // 몸짓 사이에 쉬는 시간(초)
const GRIP = { mouse: 10, touch: 24 }; // 장난감에서 이만큼(px) 벗어나 눌러도 잡힌다. 손가락은 더 넉넉하게
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param {{ scene, camera, controls, element: HTMLCanvasElement, getDog: () => object, redraw: () => void }} parts
 */
export function createPlay({ scene, camera, controls, element, getDog, redraw }) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const hearts = makeHearts();
  scene.add(hearts.group);
  const petting = createPetting(), pointer = new THREE.Vector2(), ray = new THREE.Raycaster();
  let on = false, still = false, pets = false;
  let games = null; // 들판에 나가 있는 동안의 놀이(games.js)
  let onMark = () => {}; // 들판에서 땅을 눌렀을 때
  let entrance = null; // 사진을 뛰어넘으며 나오는 동안(entrance.js)
  let idle = WAIT[0], turnNo = 0, seed = 0.37, burst = null, heartNo = 0;
  let hand = null; // 마우스가 잡은 것 { what: "ball" | "rope" | "pet" | "ground", plane }
  let petFor = 0, lookedAt = 0, tall = 0;
  const gaze = [0, 0];

  const motion = () => getDog().motion;
  const random = () => (seed = (seed * 9301 + 0.49297) % 1);

  /** 화면의 오른쪽과 보는 사람 쪽을 바닥 위의 방향으로 */
  function axes() {
    const side = V(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
    return { side, near: side.clone().cross(UP) };
  }
  /** 강아지 기준 자리(처음 자세의 점)가 지금 있는 자리 */
  function onBone(name, p) {
    const m = motion(), o = m.names.indexOf(name) * 12, n = m.now, row = (i) => n[o + i] * p.x + n[o + i + 1] * p.y + n[o + i + 2] * p.z + n[o + i + 3];
    return V(row(0), row(4), row(8));
  }
  const mouth = (ahead = 0, down = 0) => onBone("jaw", getDog().mouth.clone().add(V(0, -down, ahead)));

  // ---- 마우스와 손가락
  function seen(event) {
    const { left, top, width, height } = element.getBoundingClientRect();
    pointer.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2);
    ray.setFromCamera(pointer, camera);
    return ray.ray;
  }
  /** 화면에서 px만큼인 길이가 그 점이 있는 깊이에서는 몇 m인지 */
  const lengthAt = (point, px) => (2 * px * -point.clone().applyMatrix4(camera.matrixWorldInverse).z) / (camera.projectionMatrix.elements[5] * element.clientHeight);

  function touched(event) {
    const line = seen(event), px = event.pointerType === "touch" ? GRIP.touch : GRIP.mouse;
    const toy = games?.touched(line, (point) => lengthAt(point, px));
    if (toy) return toy;
    if (!pets || entrance || (games && games.state !== "idle")) return null;
    const hit = getDog().touch(line);
    return hit && { what: "pet", at: hit.over };
  }
  function goTo(event, isNew) {
    const at = seen(event).intersectPlane(FLOOR, V());
    if (!at) return; // 하늘
    games.goTo(at.x, at.z, true);
    if (isNew) onMark(at.x, at.z);
  }
  function down(event) {
    if (!on || event.button || hand) return;
    const hit = touched(event) ?? (games && { what: "ground" });
    if (!hit) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    controls.enabled = false;
    element.setPointerCapture?.(event.pointerId);
    hand = { what: hit.what, id: event.pointerId };
    if (hit.what === "ground") return goTo(event, true);
    motion().acting = null;
    hand.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axes().near, hit.at); // 장난감은 화면과 나란한 벽을 따라 움직인다
    if (hit.what === "pet") games?.stand();
    else games.grab(hit);
    element.style.cursor = hit.what === "pet" ? "" : "grabbing";
    redraw();
  }
  function move(event) {
    if (!on) return;
    if (!hand) {
      const now = performance.now();
      if (now - lookedAt < 40) return;
      lookedAt = now;
      const hit = touched(event);
      element.style.cursor = hit && hit.what !== "pet" ? "grab" : games && !hit ? "pointer" : "";
      return;
    }
    if (event.pointerId !== hand.id) return;
    if (hand.what === "ground") return goTo(event, false);
    const at = seen(event).intersectPlane(hand.plane, V());
    if (hand.what !== "pet" && at) games.drag(at);
    redraw();
  }
  function up(event) {
    if (!hand || event.pointerId !== hand.id) return;
    const { what } = hand;
    hand = null;
    controls.enabled = !games;
    element.style.cursor = "";
    if (what === "ground") games?.letGo();
    else if (what !== "pet") games?.release();
  }
  const listen = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up };
  for (const [name, act] of Object.entries(listen)) element.addEventListener(name, act, { capture: true });

  // ---- 강아지 움직이기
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
  /** 가만히 있으면 하품, 코 핥기, 털기, 긁기를 차례로 한다 */
  function rest(dt) {
    const m = motion();
    if (m.acting || m.action || hand || still || petting.glad > 0) return;
    idle -= dt;
    if (idle > 0) return;
    m.play(IDLE[turnNo++ % IDLE.length]);
    idle = mix(...WAIT, random());
  }

  /** motion.js가 매 장면 부른다 */
  function pose(P, dt) {
    const m = motion();
    if (!m.acting) { // 몸짓을 하며 얼굴을 돌릴 때는 보는 사람 쪽으로
      m.facing = turnTo(m.at.yaw, Math.atan2(camera.position.x - m.at.x, camera.position.z - m.at.z));
      m.toward = m.facing < 0 ? -1 : 1;
    }
    petting.pose(P, dt, m.time);
    petFor = petting.glad > 0.5 && petting.fast > 0.05 ? petFor + dt : Math.max(0, petFor - dt * 2);
    if (petFor > 0.9 && Math.floor(petFor / 0.62) > Math.floor((petFor - dt) / 0.62)) heart(1);

    let played = {};
    if (entrance) {
      const was = entrance.landed, isDone = entrance.pose(P, dt);
      if (!was && entrance.landed) heart(8, 0.05);
      if (isDone) {
        entrance.dispose();
        entrance = null;
        Object.assign(m.at, { x: 0, z: 0, yaw: 0 });
        m.roams = false;
      }
    } else {
      if (games) played = games.pose(P, dt);
      if (!games || games.isFree) rest(dt);
      else idle = Math.max(idle, WAIT[0]);
    }
    look(P, m.wantBow ? null : played.gazeAt, dt);
    P.jaw += played.jaw ?? 0;
    m.holding = Boolean(played.holding);
    if (burst && (burst.wait -= dt) <= 0) {
      pop();
      burst.wait = 0.11;
      if (--burst.n <= 0) burst = null;
    }
  }
  /** 손 밑의 털을 누른다. 강아지가 움직여도 손은 화면의 그 자리에 있으므로 매 장면 다시 찾는다 */
  function stroke(dt) {
    const isRubbing = hand?.what === "pet";
    if (isRubbing) ray.setFromCamera(pointer, camera);
    const hit = isRubbing ? getDog().touch(ray.ray) : null;
    petting.feel(hit, isRubbing ? ray.ray.intersectPlane(hand.plane, V()) ?? hand.plane.coplanarPoint(V()) : null, dt, motion().scale);
    getDog().press(hit && { at: hit.at, normal: hit.normal, rub: petting.rub }, dt);
  }
  function heart(n, wait = 0) { burst = { n, wait }; }
  function pop() {
    const m = motion(), u = m.scale, i = heartNo++, aside = ((i * 0.618) % 1) - 0.5, high = ((i * 0.37) % 1) * 0.03 * u;
    const at = onBone("head", V(0, m.rest.head.y + 0.05 * u, m.rest.head.z)).addScaledVector(axes().side, aside * 0.26 * u).add(V(0, high, 0));
    hearts.pop(at, (0.0125 + 0.007 * ((i * 0.71) % 1)) * u, i);
  }
  /** 하던 일을 모두 그만두고 가만히 서게 한다 */
  function reset() {
    const m = motion();
    entrance?.dispose();
    entrance = hand = null;
    m.acting = m.action = null;
    m.wantBow = m.wantRun = m.hidden = m.holding = false;
    m.dash = m.steer = m.push = 0;
    m.glide = 1;
    element.style.cursor = "";
    idle = WAIT[0];
  }

  return {
    axes, mouth, onBone, heart,
    attach() {
      const m = motion();
      m.extra = pose;
      m.panting = true;
      on = true;
    },
    /** 화면을 그리기 전에. 강아지 자세가 정해진 뒤 물건과 하트를 움직인다 */
    update(dt) {
      tall = clamp(tall + (motion().acting === "joy" ? dt / 0.35 : -dt / 0.6));
      if (!on || dt <= 0) return;
      stroke(dt);
      games?.update(dt);
      hearts.move(dt, camera);
    },
    /** 강아지를 끌면 쓰다듬을지. 상품 창처럼 옷을 돌려 보는 화면에서는 끈다. 거기서는 강아지를 끌면 돌아간다 */
    letPet(yes) { pets = yes; },
    /** 돌던 사진을 뛰어넘으며 나온다 */
    enter(next) {
      entrance?.dispose();
      entrance = next;
      motion().acting = null;
    },
    get busy() { return Boolean(entrance || hand || (games && !games.isFree)); },
    /** 장바구니에 담았을 때 */
    cheer() { if (this.react("joy")) heart(14, 0.15); },
    /** 옷 사이즈나 먹거리 판정에 맞는 몸짓. 하트는 좋은 결과에만 띄운다. 들판에서 뛰어가던 중이면 멈춰서 하고, 놀던 중이면 하지 않는다 */
    react(name) {
      if (entrance || !QUIET.has(name) || (games && games.state !== "idle")) return false;
      games?.stand();
      motion().play(name);
      if (name === "spin") heart(6, 0.3);
      return true;
    },
    setStill(yes) { still = yes; },
    /** 일어서서 뛰거나 사진을 뛰어넘을 때 위쪽 버튼에 가리지 않게 물러서는 정도(0~1) */
    get back() { return Math.max(entrance?.back ?? 0, step(0, 1, tall)); },
    /** 화면에 나와 있어야 하는 것들의 자리를 add(점, 반지름)로 알려 준다 */
    eachThing(add) {
      for (const heart of hearts.group.children) add(heart.position, heart.scale.x * 1.3);
      entrance?.eachCorner(add);
    },
    /** 들판의 놀이를 시작한다(next). null이면 그만두고 받침 가운데로 돌아온다 */
    roam(next, mark = () => {}) {
      reset();
      games = next;
      onMark = mark;
      controls.enabled = !games;
      motion().roams = Boolean(games);
      if (games) return;
      Object.assign(motion().at, { x: 0, z: 0, yaw: 0 });
      motion().first = true; // 털이 옛 자리에서 끌려오지 않게
    },
    /** 시험용: 머리의 자리 */
    headAt: () => onBone("head", motion().rest.head.clone().add(V(0, 0.018, 0.022).multiplyScalar(motion().scale))),
    dispose() {
      for (const [name, act] of Object.entries(listen)) element.removeEventListener(name, act, { capture: true });
      entrance?.dispose();
      hearts.dispose();
    },
  };
}
