// 점 3D 강아지를 보여 주는 화면이에요. 리액트 없이도, Next.js에서도 그대로 써요.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import { buildGarment, compareSize, createCoatCover, createFur, loadGarment, readBody, shapeGarment } from "./garment-fit.js";
import { createSway } from "./fur-sway.js";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "./viewScale.js";

// 보는 방향: [좌우 각도, 위아래 각도]. 강아지 얼굴이 정면으로 보이는 쪽이 0도예요.
export const VIEWS = {
  start: [50, 16], // 처음 보이는 모습: 얼굴, 옆면, 네 발이 같이 보여요.
  front: [0, 12],
  right: [-90, 12],
  back: [180, 12],
  left: [90, 12],
  top: [0, 80],
  belly: [40, -55], // 배와 발바닥
};

export function createDogViewer(box) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 1, 0.01, 100); // 멀리서 당겨 본 시야. 가까이서 넓게 보면 앞발이 커 보이고 뒷발이 떠 보여요.
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: devicePixelRatio < 1.5 }); // 일반 화면에서만 옷 가장자리를 다듬어요.
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  box.append(renderer.domElement);
  let dirty = true; // 바뀐 것이 있을 때만 다시 그려서 노트북이 덜 뜨거워요.
  const redraw = () => { dirty = true; };
  const spark = new SparkRenderer({ renderer, onDirty: redraw });
  scene.add(spark);
  // 강아지 점에는 사진 속 빛이 이미 들어 있어서, 이 빛은 옷에만 닿아요.
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc4bdb4, 2.5), sun);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false; // 강아지 위에서 휠을 굴려도 페이지가 스크롤되게
  renderer.domElement.style.touchAction = "pan-y"; // 휴대폰에서 위아래로 밀면 페이지가 움직이게

  let dog = null;
  let floor = null; // 둥근 받침과 발밑 그림자
  let parts = null; // 옷, 털, 꼬리에 필요한 것: 몸 모양, 옷에 닿는 털 누르기, 움직이는 털
  let worn = null;
  let change = null; // 옷을 갈아입는 중: { leaving: 벗을 옷들, done }
  let arriving = null; // 새 강아지의 점이 화면에 나오기를 기다리는 중: { meshes, frames, done }
  let wagging = false;
  let swaying = false;
  const garments = new Map();
  let ticket = 0; // 늦게 도착한 이전 강아지가 새 강아지를 덮지 않게 해요.
  let radius = 1;
  let front = 0; // 이 3D에서 강아지 얼굴이 있는 방향
  let move = null;

  function resize() {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.zoom = Math.min(VIEW_SCALE, camera.aspect * VIEW_SIDE_SCALE); // 좁은 화면에서는 같은 그림을 그대로 줄여요. EmptyFloor와 자리가 맞아요.
    camera.updateProjectionMatrix();
    redraw();
  }
  const watcher = new ResizeObserver(resize);
  watcher.observe(box);
  resize();

  function distance() {
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    return radius / Math.sin(half);
  }

  function place(yaw, pitch, far = distance()) {
    const a = THREE.MathUtils.degToRad(yaw);
    const b = THREE.MathUtils.degToRad(pitch);
    camera.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b))
      .multiplyScalar(far).add(controls.target);
  }

  function look(name, smooth = true) {
    const yaw = VIEWS[name][0] + front;
    const pitch = VIEWS[name][1];
    if (!smooth || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      move = null;
      place(yaw, pitch);
      controls.update();
      return;
    }
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const yaw0 = THREE.MathUtils.radToDeg(from.theta);
    const turn = ((((yaw - yaw0) % 360) + 540) % 360) - 180; // 가까운 쪽으로 돌아요.
    move = { start: performance.now(), yaw0, turn, pitch0: 90 - THREE.MathUtils.radToDeg(from.phi), pitch, far0: from.radius };
  }
  controls.addEventListener("start", () => { move = null; });
  controls.addEventListener("change", redraw);

  /**
   * 강아지를 보여 줘요.
   * coatUrl(몸 털), tailUrl(꼬리), fitUrl(몸 모양)은 prepare.py로 준비한 강아지에게만 있어요. 없으면 옷과 털 움직임은 못 써요.
   */
  async function show(url, { frontAngle = 0, coatUrl, tailUrl, fitUrl, onProgress } = {}) {
    const mine = ++ticket;
    const got = {};
    const load = async (from) => {
      if (!from) return null;
      const bytes = await download(from, (n) => { got[from] = n; onProgress?.(Object.values(got).reduce((x, y) => x + y)); });
      const mesh = new SplatMesh({ fileBytes: bytes, fileName: "dog.spz" });
      await mesh.initialized;
      return mesh;
    };
    const [next, coat, tail, fit] = await Promise.all([load(url), load(coatUrl), load(tailUrl), fitUrl ? fetchJson(fitUrl) : null]);
    if (mine !== ticket) { for (const x of [next, coat, tail]) x?.dispose(); return false; }
    clear();
    dog = next;
    front = frontAngle;
    const size = dog.getBoundingBox(true);
    size.getCenter(controls.target);
    const box3 = size.getSize(new THREE.Vector3());
    const plate = Math.max(box3.x, box3.z) * 0.62;
    radius = Math.max(box3.length() / 2 * 0.9, plate);
    controls.minDistance = radius * 0.5;
    controls.maxDistance = distance() * 1.6;
    scene.add(dog);
    if (fit?.feet) controls.target.y -= plate * 0.14; // 받침 앞쪽 끝까지 화면에 들어오게
    if (fit) {
      const a = THREE.MathUtils.degToRad(front);
      const forward = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const toWeb = new THREE.Matrix4().makeBasis(forward, new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), new THREE.Vector3(0, 1, 0));
      if (fit.feet) {
        // 머리와 꼬리까지 넣은 상자의 가운데가 아니라 네 발의 가운데를 받침 가운데에 맞춰요.
        const feet = new THREE.Box3().setFromPoints(fit.feet.map((foot) => new THREE.Vector3(...foot).applyMatrix4(toWeb)));
        controls.target.x = (feet.min.x + feet.max.x) / 2;
        controls.target.z = (feet.min.z + feet.max.z) / 2;
      }
      const body = readBody(fit);
      const toDog = toWeb.clone().invert();
      const press = [createFur(dog, body, toDog)];
      const hair = [];
      // 사진 속 꼬리를 그대로 쓰는 강아지는 몸 점과 몸 털이 꼬리를 함께 흔들어요.
      const own = fit.ownTail && { ...fit.ownTail, root: new THREE.Vector3(...fit.ownTail.root).applyMatrix4(toWeb) };
      if (own) hair.push({ mesh: dog, motion: createSway(dog, { forward, own }) });
      if (coat) {
        press.push(createCoatCover(coat, body, toDog));
        hair.push({ mesh: coat, motion: createSway(coat, { steps: fit.coatSteps, forward, own }) });
      }
      if (tail) {
        const core = fit.tailCore.map((p) => new THREE.Vector3(...p).applyMatrix4(toWeb));
        hair.push({ mesh: tail, motion: createSway(tail, { steps: fit.tailSteps, forward, core }) });
      }
      for (const { mesh } of hair) if (mesh !== dog) scene.add(mesh);
      if (fit.feet) scene.add(floor = createFloor(fit.feet, toWeb, controls.target, plate));
      parts = { body, toWeb, hair, press: (form) => press.forEach((f) => f(form)) };
      sway(swaying);
      wag(wagging);
    }
    move = null;
    place(front + VIEWS.start[0], VIEWS.start[1]);
    controls.update();
    redraw();
    // 점은 정렬이 끝난 뒤에야 화면에 나와요. 그때까지 기다려야 빈 받침만 먼저 보이지 않아요.
    return new Promise((done) => { arriving = { meshes: [dog, ...(parts?.hair ?? []).map((h) => h.mesh)], frames: 0, done }; });
  }

  function finishArriving(shown) {
    arriving?.done(shown);
    arriving = null;
  }

  function dogOnScreen() {
    if (++arriving.frames > 300) return true; // 혹시 신호가 안 와도 강아지는 보여 줘요.
    return arriving.meshes.every((mesh) => spark.display.mapping.some(({ node }) => node === mesh));
  }

  function clear() {
    finishArriving(false);
    swapClothes(null);
    finishChange();
    for (const x of new Set([dog, ...(parts?.hair ?? []).map((h) => h.mesh)])) if (x) { scene.remove(x); x.dispose(); }
    if (floor) {
      scene.remove(floor);
      floor.traverse((x) => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); });
    }
    dog = parts = floor = null;
  }

  // 점(털, 뽀글이)은 정렬이 끝난 뒤에야 화면에 나와요. 천을 먼저 바꾸면 털이 옷을 뚫고 보이는 순간이 생겨서,
  // 점이 준비될 때까지 전 옷을 그대로 두었다가 한 번에 바꿔요.
  function swapClothes(next) {
    const leaving = change?.leaving ?? [];
    change?.done(false);
    if (worn) { scene.remove(worn.curls); leaving.push(worn); }
    if (next) { next.cloth.visible = false; scene.add(next.curls, next.cloth); }
    worn = next;
    redraw();
    return new Promise((done) => { change = { leaving, done, frames: 0 }; });
  }

  function finishChange() {
    for (const old of change.leaving) { scene.remove(old.cloth); old.dispose(); }
    if (worn) worn.cloth.visible = true;
    change.done(true);
    change = null;
    redraw();
  }

  function pointsReady() {
    const onScreen = (curls) => spark.display.mapping.some(({ node }) => node === curls);
    if (++change.frames > 300) return true; // 혹시 신호가 안 와도 옷은 보여 줘요.
    return (!worn || onScreen(worn.curls)) && !change.leaving.some((old) => onScreen(old.curls));
  }

  /**
   * 옷을 입혀요. sizeName: "S", "M", "L"처럼 garment.json에 있는 이름, dogCm: { neck, chest, back }
   * 돌려주는 값: 치수 차이를 적은 문장들
   */
  async function wear(garmentUrl, sizeName, dogCm) {
    const mine = ticket;
    if (!parts) throw new Error("이 강아지는 아직 옷을 입을 준비가 안 됐어요. prepare.py를 먼저 실행해 주세요.");
    const order = (parts.order = (parts.order ?? 0) + 1); // 버튼을 빨리 누르면 마지막 것만 입혀요.
    if (!garments.has(garmentUrl)) garments.set(garmentUrl, loadGarment(garmentUrl));
    const garment = await garments.get(garmentUrl).catch((e) => { garments.delete(garmentUrl); throw e; });
    const size = garment.sizes.find((x) => x.size === sizeName);
    if (!size) throw new Error(`${sizeName} 사이즈가 없어요.`);
    if (mine !== ticket || order !== parts.order) return null;
    const form = shapeGarment(parts.body, dogCm, size);
    const next = buildGarment(parts.body, form, garment.look);
    next.cloth.applyMatrix4(parts.toWeb);
    next.curls.applyMatrix4(parts.toWeb);
    await next.ready;
    if (mine !== ticket || order !== parts.order) { next.dispose(); return null; }
    parts.press(form);
    return (await swapClothes(next)) ? compareSize(dogCm, size) : null;
  }

  function takeOff() {
    if (!parts) return;
    parts.order = (parts.order ?? 0) + 1;
    if (!worn) return;
    parts.press(null);
    swapClothes(null);
  }

  /** 꼬리 흔들기 */
  function wag(on) {
    wagging = on;
    parts?.hair.forEach((h) => h.motion.wag(on));
  }

  /** 털이 바람에 살랑거리기 */
  function sway(on) {
    swaying = on;
    parts?.hair.forEach((h) => h.motion.sway(on));
  }

  // 계속 움직이는 동안 화면이 버벅이면 해상도를 한 단계씩 낮춰요.
  let slow = 0;
  function keepSmooth(seconds) {
    slow = seconds > 0.045 && seconds < 0.5 ? slow + 1 : Math.max(0, slow - 1);
    if (slow < 40 || renderer.getPixelRatio() <= 0.75) return;
    slow = 0;
    renderer.setPixelRatio(Math.max(0.75, renderer.getPixelRatio() * 0.75));
    resize();
  }

  let last = 0;
  renderer.setAnimationLoop((now) => {
    if (move) {
      const t = Math.min((now - move.start) / 700, 1);
      const e = 1 - (1 - t) ** 3;
      const mix = (a, b) => a + (b - a) * e;
      place(move.yaw0 + move.turn * e, mix(move.pitch0, move.pitch), mix(move.far0, distance()));
      if (t === 1) move = null;
    }
    controls.update();
    const seconds = (now - last) / 1000;
    last = now;
    const moving = (parts?.hair ?? []).map((h) => h.motion.step(Math.min(seconds, 0.1)));
    if (moving.some(Boolean)) { dirty = true; keepSmooth(seconds); }
    if (change && pointsReady()) finishChange();
    if (arriving && dogOnScreen()) finishArriving(true);
    if (!dirty) return;
    dirty = false;
    sun.position.copy(camera.position).sub(controls.target).normalize().multiplyScalar(0.7).add(new THREE.Vector3(0, 1, 0)); // 빛은 늘 보는 쪽 위에서
    if (floor) floor.visible = camera.position.y > floor.position.y; // 배를 볼 때는 받침을 치워요.
    renderer.render(scene, camera);
  });

  return {
    show,
    look,
    wear,
    takeOff,
    wag,
    sway,
    dispose() {
      ticket++;
      renderer.setAnimationLoop(null);
      watcher.disconnect();
      controls.dispose();
      clear();
      spark.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

/** 강아지가 서 있는 둥근 받침과 발밑 그림자. feet = 발마다 [앞, 왼쪽, 바닥 높이] */
function createFloor(feet, toWeb, center, radius) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext("2d");
  const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) fade.addColorStop(i / 8, `rgba(58,42,30,${(1 - i / 8) ** 2})`);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  const spots = feet.map((foot) => new THREE.Vector3(...foot).applyMatrix4(toWeb));
  const floor = new THREE.Group();
  floor.position.set(center.x, Math.min(...spots.map((p) => p.y)), center.z);
  const turn = new THREE.Euler().setFromRotationMatrix(toWeb);

  const edge = [[0, 0], [radius - 0.015, 0], [radius - 0.004, -0.004], [radius, -0.015], [radius, -0.05]];
  floor.add(new THREE.Mesh(new THREE.LatheGeometry(edge.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 96), new THREE.MeshLambertMaterial({ color: 0xe7ded1 })));
  const add = (at, long, wide, opacity) => {
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(long, wide), new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false }));
    spot.position.set(at.x - center.x, 0.002, at.z - center.z);
    spot.rotation.copy(turn);
    spot.renderOrder = -1;
    floor.add(spot);
  };
  const spread = (k) => Math.max(...feet.map((foot) => foot[k])) - Math.min(...feet.map((foot) => foot[k]));
  add(spots.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(spots.length), spread(0) + 0.45, spread(1) + 0.35, 0.4);
  for (const at of spots) add(at, 0.24, 0.22, 0.6);
  return floor;
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`몸 모양 파일을 받지 못했어요 (${res.status})`);
  return res.json();
}

async function download(url, onProgress) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`3D 파일을 받지 못했어요 (${res.status})`);
  const parts = [];
  let size = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    onProgress?.(size);
  }
  const blob = new Blob(parts);
  // 링크용 화면은 .spz를 올릴 수 없어서 글자로 바꾼 파일을 써요.
  if (!url.endsWith(".json")) return new Uint8Array(await blob.arrayBuffer());
  const { spz } = JSON.parse(await blob.text());
  return Uint8Array.from(atob(spz), (c) => c.charCodeAt(0));
}
