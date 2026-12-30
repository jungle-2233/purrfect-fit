// 움직이는 강아지를 화면에 띄운다: 카메라, 조명, 받침, 그리기 반복.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "../viewScale.js";
import { loadDog } from "./dog.js";
import { createEnvironment } from "./environment.js";
import { createFloor } from "./floor.js";
import { keepSmooth } from "./quality.js";
import { standInFor } from "./stand-in.js";
import { createUserView } from "./user-view.js";

// 처음 보이는 모습: [좌우 각도, 위아래 각도]. 정면이 0도이고, 얼굴·옆면·네 발이 같이 보인다.
const START = [50, 16];
// 받침 반지름 = 기본 강아지 길이 × PLATE, 카메라가 바라보는 높이 = 받침 반지름 × EYE_LEVEL.
// EmptyFloor.tsx의 그림이 이 값에 맞춰져 있어서, 바꾸면 그쪽도 다시 맞춰야 한다.
const PLATE = 0.62;
const EYE_LEVEL = 0.502;
const BASE_LENGTH = 0.56; // 기본 강아지의 주둥이 끝에서 꼬리털 끝까지(m)
const GROW = [0.5, 1.1]; // 화면에서 강아지가 기본보다 작아지고 커지는 한계. 1.1보다 크면 휴대폰에서 돌릴 때 옆이 잘린다
// 모자의 높이가 강아지 길이만 할 때 그림을 줄이는 비율과 내리는 거리(화면 높이의 반 = 1)
const HAT_SHRINK = 0.45;
const HAT_DROP = 0.6;

export function createDogStage(box) {
  let sideAspect = 1; // 양옆으로 더 그리는 폭(--dog-bleed)을 뺀 칸의 비율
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
  let coming = []; // 곧 입을 것 같은 옷들(DogOutfit)
  let still = false;
  let dirty = true; // 멈춰 있을 때는 바뀐 것이 있을 때만 그린다
  let last = 0;
  let dressing = 0; // 만들고 있는 옷의 수
  let action = null;
  let onActionChange = () => {};
  let strands = 0;
  let onStrandsChange = () => {};
  let onFitLines = null;
  let away = null; // 다른 칸에 가 있는 동안, 돌아올 때 되돌릴 것들
  let headroom = 0; // 쓰고 있는 모자의 높이 ÷ 강아지 길이. 모자를 바꾸면 서서히 따라간다
  const redraw = () => { dirty = true; };
  controls.addEventListener("change", redraw);
  const view = createUserView(renderer.domElement, controls, redraw);

  function resize() {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    const bleed = parseFloat(getComputedStyle(box).getPropertyValue("--dog-bleed")) || 0;
    sideAspect = (w - bleed * 2) / h;
    applyZoom();
    if (dog) draw(0); // 크기를 바꾸면 그림이 지워져서 바로 다시 그린다
  }
  const watcher = new ResizeObserver(resize);

  function applyZoom() {
    camera.zoom = Math.min(VIEW_SCALE, sideAspect * VIEW_SIDE_SCALE) * view.zoom;
    camera.updateProjectionMatrix();
    leaveHeadroom();
  }

  /** 높은 모자가 위쪽 버튼에 가리거나 잘리지 않게, 모자의 높이만큼 그림을 줄이고 내린다. */
  function leaveHeadroom() {
    if (!headroom) return;
    const lens = camera.projectionMatrix.elements,
      scale = 1 - HAT_SHRINK * headroom;
    lens[0] *= scale;
    lens[5] *= scale;
    lens[9] = lens[9] * scale + HAT_DROP * headroom;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  /**
   * 강아지 크기가 달라져도 받침이 화면에서 같은 자리에 오게 카메라 거리를 맞춘다. 돌려 보던 각도는 그대로 둔다.
   * 작은 강아지는 실제 크기 비율대로 작게 보인다. GROW보다 큰 강아지만 받침 밖으로 나가지 않게 줄여서 보여준다.
   */
  function frame() {
    const grow = THREE.MathUtils.clamp(dog.length / BASE_LENGTH, ...GROW);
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
    onFitLines?.(fitLines());
  }

  /** 보는 방향을 바꾼다. 거리는 frame이 맞춘다. */
  function lookFrom(direction) {
    controls.enableDamping = false; // 돌리던 힘이 남아 있으면 버린다
    controls.update();
    controls.enableDamping = true;
    camera.position.copy(direction).add(controls.target);
    frame();
  }

  function moveTo(next) {
    watcher.unobserve(box);
    box = next;
    box.append(renderer.domElement);
    watcher.observe(box);
    resize();
  }

  /** 몸을 재는 선이 화면에서 놓인 자리(px) { neck, chest, back } */
  function fitLines() {
    const lines = dog.fitMap.lines(camera.position.x < 0 ? -1 : 1),
      at = new THREE.Vector3(),
      toScreen = (p) => {
        at.set(...p).applyMatrix4(dog.group.matrixWorld).project(camera);
        return [((at.x + 1) / 2) * box.clientWidth, ((1 - at.y) / 2) * box.clientHeight];
      };
    return Object.fromEntries(Object.entries(lines).map(([part, line]) => [part, line.map(toScreen)]));
  }

  const quality = keepSmooth(() => dog, {
    redraw,
    warm: (level) => dog.warm(level, camera, scene),
    signal: stopping.signal,
    isCrowded: () => dog.isCrowded(),
  });

  function tick(now) {
    const ms = last ? now - last : 16;
    last = now;
    controls.update();
    if (still && !dirty) return;
    dirty = false;
    const { turn, grow } = view.step(ms / 1000, still);
    const rise = dog.headwear.rise / dog.length;
    headroom = still || Math.abs(rise - headroom) < 0.002 ? rise : headroom + (rise - headroom) * (1 - Math.exp(-ms / 180));
    applyZoom();
    if (!still) dog.motion.nudge(turn, grow); // 귀와 꼬리가 돌리는 쪽보다 늦게 따라오게
    draw(still ? 0 : ms / 1000);
    if (!still && !dressing) quality.measure(ms, now);
    if (!away && dog.motion.action !== action) {
      action = dog.motion.action;
      onActionChange(action);
    }
    if (dog.strands !== strands) {
      strands = dog.strands;
      onStrandsChange(strands);
    }
  }

  function run() {
    last = 0;
    quality.reset();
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
      dog.onRedraw = redraw;
      dog.planOutfits(coming); // 치수를 받으면 바로 만들기 시작한다
      scene.add(dog.group);
      dog.setFit(size);
      dog.setLook(look);
      lookFrom(startDirection());
      watcher.observe(box);
      resize();
      run();
      dog.warmClothes(camera, scene).catch(() => {}); // 못 하면 처음 입힐 때 준비한다
    },
    /** 강아지 파일에 적힌 그 품종의 보통 치수(cm). 없으면 null */
    usualSize: () => dog?.breed.cm ?? null,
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
    /** 옷(DogOutfit)을 입힌다. null이면 벗는다. 다 입혔으면 true, 그사이 다른 옷을 골랐으면 false를 준다. */
    async wear(outfit) {
      dressing++;
      try {
        return await dog.wear(outfit);
      } finally {
        dressing--;
        last = 0;
        quality.reset(); // 느려진 시간을 버벅임으로 세지 않게
        redraw();
      }
    },
    /** 곧 입을 것 같은 옷들(DogOutfit)을 쉬는 동안 미리 만들어 둔다. 누르면 바로 입는다. 강아지를 불러오는 동안에도 부를 수 있다. */
    planOutfits(outfits) {
      coming = outfits;
      dog?.planOutfits(outfits);
    },
    /** 끼거나 남는 부위의 옷을 칠하고(fit-map.js), 그릴 때마다 몸을 재는 선의 자리를 알려 준다. marks가 비면 그만둔다. */
    setFitMarks(marks, onLines) {
      dog.fitMap.paint(marks);
      onFitLines = marks.length > 0 ? onLines : null;
      redraw();
    },
    setStill(on) {
      still = on;
      if (still) { settle(); quality.finest(() => still); }
      last = 0;
      redraw();
    },
    /**
     * 강아지를 다른 칸(there)으로 옮겨 처음 각도로 가만히 세운다. 원래 칸에는 지금 모습을 그림으로 남긴다.
     * @param productId 그 칸에서 보여 줄 상품. 다른 상품을 입고 있으면 벗고 간다
     */
    lend(there, productId) {
      if (!away) {
        draw(0);
        const standIn = standInFor(renderer.domElement);
        renderer.domElement.replaceWith(standIn);
        const { level } = dog;
        away = { home: box, standIn, level, from: camera.position.clone().sub(controls.target), resume: dog.motion.keep(), unzoom: view.restart() };
      }
      if (dog.wornId !== productId) dog.wear(null);
      this.setStill(true);
      lookFrom(startDirection());
      moveTo(there);
    },
    /** lend로 간 강아지가 원래 칸으로 돌아와, 보던 각도에서 하던 동작을 이어서 한다. */
    comeHome() {
      if (!away) return;
      const { home, standIn, level, from, resume, unzoom } = away;
      away = null;
      this.setFitMarks([]);
      if (!still) { resume(); dog.setLevel(level); }
      unzoom();
      lookFrom(from);
      standIn.remove();
      moveTo(home);
      run();
    },
    /** "lick" | "walk" | null */
    play(name) {
      if (name !== dog.motion.action) dog.motion.play(name);
    },
    /** 동작이 시작되거나 저절로 끝날 때 알려 준다. */
    onAction(callback) { onActionChange = callback; },
    /** 기기에 맞춰 털 수가 바뀔 때 알려 준다. */
    onStrands(callback) { onStrandsChange = callback; },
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
      away?.standIn.remove();
      away = null;
    },
  };
}

function startDirection() {
  const [yaw, pitch] = START.map(THREE.MathUtils.degToRad);
  return new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - pitch, yaw);
}
