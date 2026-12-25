// 움직이는 강아지를 화면에 띄운다: 카메라, 조명, 받침, 그리기 반복, 털 수 조절.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "../viewScale.js";
import { loadDog } from "./dog.js";
import { createFloor } from "./floor.js";
import { createUserView } from "./user-view.js";

// 처음 보이는 모습: [좌우 각도, 위아래 각도]. 정면이 0도이고, 얼굴·옆면·네 발이 같이 보인다.
const START = [50, 16];
// 받침 반지름 = 기본 강아지 길이 × PLATE, 카메라가 바라보는 높이 = 받침 반지름 × EYE_LEVEL.
// EmptyFloor.tsx의 그림이 이 값에 맞춰져 있어서, 바꾸면 그쪽도 다시 맞춰야 한다.
const PLATE = 0.62;
const EYE_LEVEL = 0.502;
const BASE_LENGTH = 0.56; // 기본 강아지의 주둥이 끝에서 꼬리털 끝까지(m)
const GROW = [0.8, 1.08]; // 화면에서 강아지가 기본보다 작아지고 커지는 한계. 1.1보다 크면 휴대폰에서 돌릴 때 옆이 잘린다

const SLOW_MS = 36; // 한 장면이 이보다 오래 걸리면 느린 것으로 본다 (약 28장면/초)
const MIN_STRANDS = 70000;
const MORE_AFTER_MS = 1500; // 이만큼 매끄럽게 움직이면 나머지 털을 받는다

export function createDogStage(box) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(2); // 칸이 작아서 보통 화면에서도 2배로 그린다. 1배로 그리면 털이 점점이 거칠게 보인다
  renderer.toneMapping = THREE.NeutralToneMapping; // 코·눈·혀에만 쓰인다. 털은 dog.js가 직접 색을 낸다.
  renderer.autoClear = false;
  box.append(renderer.domElement);

  const scene = new THREE.Scene();
  const floor = createFloor();
  const camera = new THREE.PerspectiveCamera(20, 1, 0.05, 50);
  const environment = createEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.8;
  const key = new THREE.DirectionalLight("#fff4e4", 1.6);
  key.position.set(0.45, 0.7, 0.55);
  scene.add(key);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false; // 확대·축소는 user-view.js가 한다
  renderer.domElement.style.touchAction = "pan-y"; // 휴대폰에서 위아래로 밀면 페이지가 움직이게

  const stopping = new AbortController();
  let dog = null;
  let still = false;
  let dirty = true; // 멈춰 있을 때는 바뀐 것이 있을 때만 그린다
  let last = 0;
  let action = null;
  let onActionChange = () => {};
  const redraw = () => { dirty = true; };
  controls.addEventListener("change", redraw);
  const view = createUserView(renderer.domElement, controls, redraw);

  function resize() {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    applyZoom();
    if (dog) draw(0); // 크기를 바꾸면 그림이 지워져서 바로 다시 그린다
  }
  const watcher = new ResizeObserver(resize);

  function applyZoom() {
    camera.zoom = Math.min(VIEW_SCALE, camera.aspect * VIEW_SIDE_SCALE) * view.zoom;
    camera.updateProjectionMatrix();
  }

  /**
   * 강아지 크기가 달라져도 받침이 화면에서 같은 자리에 오게 카메라 거리를 맞춘다. 돌려 보던 각도는 그대로 둔다.
   * 실제 크기 차이는 제곱근만큼만 보여준다. 그대로 보여주면 큰 강아지가 받침 밖으로 나간다.
   */
  function frame() {
    const grow = THREE.MathUtils.clamp(Math.sqrt(dog.length / BASE_LENGTH), ...GROW);
    const radius = (dog.length * PLATE) / grow;
    const from = camera.position.clone().sub(controls.target).normalize();
    controls.target.set(0, radius * EYE_LEVEL, dog.feetZ);
    camera.position.copy(from).multiplyScalar(radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))).add(controls.target);
    floor.place(radius, dog.feetZ);
    dog.setDisc(radius);
    controls.update();
    redraw();
  }

  function draw(seconds) {
    dog.update(seconds, camera, renderer.domElement.height * view.zoom);
    floor.lookFrom(camera, controls.target);
    renderer.clear();
    renderer.render(floor.scene, camera);
    renderer.clearDepth();
    renderer.render(scene, camera);
  }

  const strands = keepSmooth(() => dog, redraw, stopping.signal);

  function tick(now) {
    const ms = last ? now - last : 16;
    last = now;
    controls.update();
    if (still && !dirty) return;
    dirty = false;
    const { turn, grow } = view.step(ms / 1000, still);
    applyZoom();
    if (!still) dog.motion.nudge(turn, grow); // 귀와 꼬리가 돌리는 쪽보다 늦게 따라오게
    draw(still ? 0 : ms / 1000);
    if (!still) strands.measure(ms, now);
    if (dog.motion.action !== action) {
      action = dog.motion.action;
      onActionChange(action);
    }
  }

  function run() {
    last = 0;
    strands.reset();
    renderer.setAnimationLoop(dog && !document.hidden ? tick : null);
  }
  document.addEventListener("visibilitychange", run);

  /** 동작을 끝내고 네 발로 서 있는 자세가 될 때까지 시간을 미리 돌린다. */
  function settle() {
    dog.motion.play(null);
    dog.motion.calmSway();
    for (let i = 0; i < 60; i++) dog.motion.update(1 / 30);
  }

  return {
    /** 처음부터 닮은 모습으로 나타나게 치수와 특징도 함께 받는다. */
    async load(baseUrl, size, look = null) {
      const loaded = await loadDog(renderer, baseUrl, stopping.signal);
      if (stopping.signal.aborted) { loaded.dispose(); return; }
      dog = loaded;
      scene.add(dog.group);
      const [yaw, pitch] = START.map(THREE.MathUtils.degToRad);
      camera.position.setFromSphericalCoords(1, Math.PI / 2 - pitch, yaw).add(controls.target);
      dog.setFit(size);
      dog.setLook(look);
      frame();
      watcher.observe(box);
      resize();
      run();
    },
    /** 치수(cm)에 맞춰 몸 모양을 바꾼다. 모르는 값은 null */
    setSize(size) {
      dog.setFit(size);
      frame();
    },
    /** 특징 값(DogLook)에 맞춰 귀, 털 색, 곱슬함, 비율을 바꾼다. null이면 기본 강아지 */
    setLook(look) {
      dog.setLook(look);
      frame();
    },
    setStill(on) {
      still = on;
      if (still) { settle(); strands.loadRest(); }
      last = 0;
      redraw();
    },
    /** "lick" | "walk" | null */
    play(name) {
      if (name !== dog.motion.action) dog.motion.play(name);
    },
    /** 동작이 시작되거나 저절로 끝날 때 알려 준다. */
    onAction(callback) { onActionChange = callback; },
    dispose() {
      stopping.abort();
      renderer.setAnimationLoop(null);
      document.removeEventListener("visibilitychange", run);
      watcher.disconnect();
      view.dispose();
      controls.dispose();
      dog?.dispose();
      floor.dispose();
      key.dispose();
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** 눈과 코에 비치는 방 안 풍경 */
function createEnvironment(renderer) {
  const maker = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = maker.fromScene(room, 0.04);
  room.dispose();
  maker.dispose();
  return target;
}

/** 25만 올로 시작해 매끄러우면 나머지를 받아 42만 올로 늘리고, 느리면 털 수를 줄인다. */
function keepSmooth(getDog, redraw, signal) {
  let frames = [];
  let checked = 0;
  let slow = 0;
  let smoothSince = 0;
  let trimmed = false;
  let asked = false;

  async function loadRest() {
    if (asked) return;
    asked = true;
    const dog = getDog();
    try {
      await dog.loadAll(signal);
    } catch {
      return; // 못 받아도 25만 올로 계속 보여 준다
    }
    if (signal.aborted || trimmed) return;
    dog.setStrands(dog.full);
    frames = [];
    redraw();
  }

  return {
    loadRest,
    reset() { frames = []; slow = smoothSince = 0; },
    measure(ms, now) {
      if (ms < 2000) frames.push(ms);
      if (frames.length > 90) frames.shift();
      if (now - checked < 400 || frames.length < 20) return;
      checked = now;
      const dog = getDog();
      if (frames.reduce((a, b) => a + b, 0) / frames.length <= SLOW_MS) {
        slow = 0;
        smoothSince ||= now;
        if (!trimmed && now - smoothSince > MORE_AFTER_MS) loadRest();
        return;
      }
      smoothSince = 0;
      if (++slow <= 3 || dog.strands <= MIN_STRANDS) return;
      trimmed = true;
      dog.setStrands(Math.max(MIN_STRANDS, Math.round(dog.strands * 0.75)));
      frames = [];
      slow = 0;
    },
  };
}
