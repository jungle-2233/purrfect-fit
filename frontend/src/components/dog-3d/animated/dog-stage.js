// 움직이는 강아지를 화면에 띄운다: 카메라, 조명, 받침, 그리기 반복.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "../viewScale.js";
import { loadDog } from "./dog.js";
import { createCanvasArea, widen } from "./canvas-area.js";
import { createEnvironment } from "./environment.js";
import { createFloor } from "./floor.js";
import { makeEntrance } from "./entrance.js";
import { createOuting } from "./outing.js";
import { createPlay } from "./play.js";
import { keepSmooth } from "./quality.js";
import { standInFor } from "./stand-in.js";
import { createUserView } from "./user-view.js";
import { createAlbum } from "../groom/booth.js";
import { CUTS } from "../groom/cuts.js";

// 처음 보이는 모습: [좌우 각도, 위아래 각도]. 정면이 0도이고, 얼굴·옆면·네 발이 같이 보인다.
const START = [50, 16];
const LENS = 20; // 세로로 보이는 각도
// 받침 반지름 = 기본 강아지 길이 × PLATE, 카메라가 바라보는 높이 = 받침 반지름 × EYE_LEVEL.
// EmptyFloor.tsx의 그림이 이 값에 맞춰져 있어서, 바꾸면 그쪽도 다시 맞춰야 한다.
const PLATE = 0.62;
const EYE_LEVEL = 0.502;
const BASE_LENGTH = 0.56; // 기본 강아지의 주둥이 끝에서 꼬리털 끝까지(m)
const LEAP = 1.9; // 방방 뛸 때 하트까지의 높이(서 있을 때 머리 높이의 배수)
const SWAY = 40; // 걸을 때 좌우로 더 나가는 폭(px)
const PIXELS = 2; // 칸이 작아서 보통 화면에서도 2배로 그린다. 1배로 그리면 털이 점점이 거칠게 보인다
const FIELD_PIXELS = 1.25; // 들판은 화면을 꽉 채워서 덜 촘촘하게 그린다
const GROW = [0.5, 1.1]; // 화면에서 강아지가 기본보다 작아지고 커지는 한계. 1.1보다 크면 휴대폰에서 돌릴 때 옆이 잘린다
// 모자의 높이가 강아지 길이만 할 때 그림을 줄이는 비율과 내리는 거리(화면 높이의 반 = 1)
const HAT_SHRINK = 0.45;
const HAT_DROP = 0.6;

const FUR = 0.08; // 보통 강아지의 뼈에서 털끝까지(m). 화면에서 강아지가 차지하는 넓이를 셈할 때 뼈 둘레에 더한다
const HEAD = 0.12; // 머리뼈에서 주둥이와 귀 끝까지

export function createDogStage(box) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping; // 코·눈·혀에만 쓰인다. 털은 dog.js가 직접 색을 낸다.
  renderer.autoClear = false;

  const scene = new THREE.Scene();
  const floor = createFloor();
  const camera = new THREE.PerspectiveCamera(LENS, 1, 0.05, 50);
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
  let busy = 0; // 하고 있는 옷 입히기와 미용의 수
  let strands = 0;
  let onStrandsChange = () => {};
  let onFitLines = null;
  let feedNo = 0; // 먹이는 코드를 불러오는 사이에 다른 음식을 누르거나 다른 몸짓을 시켰는지 가리는 번호
  let away = null; // 다른 칸에 가 있는 동안, 돌아올 때 되돌릴 것들
  let headroom = 0; // 쓰고 있는 모자의 높이 ÷ 강아지 길이. 모자를 바꾸면 서서히 따라간다
  const redraw = () => { dirty = true; };
  controls.addEventListener("change", redraw);
  const trials = []; // 안 보이게 한 번 그려 볼 것들(tryOut)
  let radius = 1; // 받침 반지름(m)
  let serviceNo = 0; // 서비스 장면을 불러오는 사이에 다른 장면을 골랐는지 가리는 번호
  let outing = null; // 들판에 나가 있는 동안(outing.js)
  let onLeft = () => {}; // 들판에서 다 돌아왔을 때
  let outings = 0; // 들판을 불러오는 사이에 그만뒀는지 가리는 번호
  const area = createCanvasArea(renderer, camera);
  area.moveTo(box, { pixelRatio: PIXELS });
  const play = createPlay({ scene, camera, controls, element: renderer.domElement, redraw, getDog: () => dog });
  function spread() {
    floor.place(radius, dog.feetZ);
    dog.setDisc(radius);
  }
  const view = createUserView(renderer.domElement, controls, redraw);

  function resize() {
    if (!area.measure()) return;
    camera.aspect = area.width / area.height;
    controls.rotateSpeed = area.fullHeight / area.height; // 그림을 넓혀도 같은 빠르기로 돌아가게
    applyZoom();
    if (dog) draw(0); // 크기를 바꾸면 그림이 지워져서 바로 다시 그린다
  }
  const watcher = new ResizeObserver(resize);

  function applyZoom() {
    if (outing) return outing.fitLens();
    fitLens();
    area.widenLens();
  }
  /** 칸 안에 강아지와 받침이 알맞게 들어오는 렌즈 */
  function fitLens() {
    camera.zoom = Math.min(VIEW_SCALE, camera.aspect * VIEW_SIDE_SCALE) * view.zoom * (1 - 0.26 * play.back);
    camera.updateProjectionMatrix();
    // 일어서서 뛸 때 얼굴이 위쪽 버튼에 가리지 않게 화면을 조금 내린다
    camera.projectionMatrix.elements[9] += 0.13 * play.back;
    leaveHeadroom();
  }

  /** 들판에 있는 동안, 원래 칸(home)에서 보던 모습을 지금 그림의 그 자리에 똑같이 그리는 렌즈 */
  function lensOf(home) {
    const { fov, aspect, zoom } = camera, at = home.getBoundingClientRect(), all = box.getBoundingClientRect();
    camera.fov = LENS;
    camera.aspect = at.width / at.height || 1;
    fitLens();
    const lens = [...camera.projectionMatrix.elements];
    widen(lens, at.width, at.height, [at.left - all.left, at.top - all.top, all.right - at.right, all.bottom - at.bottom]);
    Object.assign(camera, { fov, aspect, zoom });
    return lens;
  }

  /** 높은 모자가 위쪽 버튼에 가리거나 잘리지 않게, 모자의 높이만큼 그림을 줄이고 내린다. */
  function leaveHeadroom() {
    if (!headroom) return;
    const lens = camera.projectionMatrix.elements,
      scale = 1 - HAT_SHRINK * headroom;
    lens[0] *= scale;
    lens[5] *= scale;
    lens[9] = lens[9] * scale + HAT_DROP * headroom;
  }

  /** 지금 화면에 나와 있는 것이 칸에서 차지하는 자리(px): [왼쪽, 위, 오른쪽, 아래] */
  function extent() {
    const spread = [Infinity, Infinity, -Infinity, -Infinity], at = new THREE.Vector3(), { motion } = dog;
    const near = (area.height * camera.zoom) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); // 1m 앞에 있는 1m의 px
    camera.updateMatrixWorld();
    function add(point, reach) {
      const px = (reach * near) / -at.copy(point).applyMatrix4(camera.matrixWorldInverse).z;
      const [x, y] = area.toBox(at.copy(point).project(camera));
      spread[0] = Math.min(spread[0], x - px);
      spread[1] = Math.min(spread[1], y - px);
      spread[2] = Math.max(spread[2], x + px);
      spread[3] = Math.max(spread[3], y + px);
    }
    for (const name of motion.names) {
      const hat = name === "head" ? dog.headwear.rise : 0;
      add(play.onBone(name, motion.rest[name]), (/^(head|jaw|ear|tail)/.test(name) ? HEAD : FUR) * motion.scale + hat);
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const y of [0, -0.09]) add(new THREE.Vector3(Math.sin(a) * radius, y * radius, dog.feetZ + Math.cos(a) * radius), 0);
    }
    play.eachThing(add);
    if (play.isShow) {
      // 방방 뛰거나 걸을 때 넓히면 화면이 끊기므로, 가만히 서 있을 때 미리 넓혀 둔다
      add(new THREE.Vector3(0, motion.rest.head.y * LEAP, dog.feetZ), 0);
      spread[0] -= SWAY;
      spread[2] += SWAY;
    }
    return spread;
  }

  /**
   * 강아지 크기가 달라져도 받침이 화면에서 같은 자리에 오게 카메라 거리를 맞춘다. 돌려 보던 각도는 그대로 둔다.
   * 작은 강아지는 실제 크기 비율대로 작게 보인다. GROW보다 큰 강아지만 받침 밖으로 나가지 않게 줄여서 보여준다.
   */
  function frame() {
    const grow = THREE.MathUtils.clamp(dog.length / BASE_LENGTH, ...GROW);
    radius = (dog.length * PLATE) / grow;
    if (outing) return; // 돌아올 때 다시 맞춘다
    const from = camera.position.clone().sub(controls.target).normalize();
    controls.target.set(0, radius * EYE_LEVEL, dog.feetZ);
    camera.position.copy(from).multiplyScalar(radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))).add(controls.target);
    spread();
    controls.update();
    redraw();
  }

  /** 안 보이게 한 번 그려 본다. 다음 장면을 그리기 바로 전에 그리고 지운다. 한 장면에 하나씩만 해서 멈춤을 나눈다 */
  const tryOut = (one, isCast) => new Promise((done) => {
    if (stopping.signal.aborted) return done();
    trials.push({ one, isCast, done });
    redraw();
  });
  // 화면을 닫으면 더 그리지 않으므로, 기다리는 쪽이 끝나지 않은 채 남지 않게 한다
  stopping.signal.addEventListener("abort", () => { for (const { done } of trials.splice(0)) done(); });
  function runTrial() {
    if (outing || trials.length === 0) return;
    const { one, isCast, done } = trials.shift();
    if (isCast) {
      dog.tryCast(one);
    } else {
      const { visible } = dog.group;
      dog.group.visible = false;
      scene.add(one);
      renderer.render(scene, camera);
      scene.remove(one);
      dog.group.visible = visible;
    }
    done();
  }

  function draw(seconds) {
    runTrial();
    dog.update(seconds, camera, outing ? (outing.party?.dots(outing.dots()) ?? outing.dots()) : area.height * area.pixels * view.zoom);
    play.update(seconds);
    floor.update(seconds);
    if (!outing && area.cover(extent(), seconds, play.isShow)) {
      controls.rotateSpeed = area.fullHeight / area.height;
      applyZoom();
    }
    renderer.clear();
    if (outing) {
      outing.update(seconds, outing.dots());
      outing.render(renderer, drawFloor);
    } else {
      drawFloor();
      renderer.clearDepth();
      dog.group.visible = !dog.motion.hidden;
      renderer.render(scene, camera);
    }
    onFitLines?.(fitLines());
  }

  /** 받침을 그린다. at = 강아지가 원래 자리에서 옮겨 간 곳. 받침은 늘 강아지 밑에 있다 */
  function drawFloor(opacity = 1, at = { x: 0, z: 0 }) {
    const { x, z } = camera.position;
    camera.position.x -= at.x;
    camera.position.z -= at.z;
    camera.updateMatrixWorld();
    floor.show(opacity);
    floor.lookFrom(camera, controls.target);
    renderer.render(floor.scene, camera);
    camera.position.x = x;
    camera.position.z = z;
    camera.updateMatrixWorld();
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
    watcher.disconnect();
    box = next;
    area.moveTo(box, { pixelRatio: outing ? FIELD_PIXELS : PIXELS });
    watch();
    resize();
  }
  /** 칸이 커지거나, 칸을 감싼 넓은 자리(data-dog-room)가 바뀌면 다시 잰다 */
  function watch() {
    watcher.observe(box);
    const room = box.closest("[data-dog-room]");
    if (room && room !== box) watcher.observe(room);
  }

  /** 몸을 재는 선이 화면에서 놓인 자리(px) { neck, chest, back } */
  function fitLines() {
    const lines = dog.fitMap.lines(camera.position.x < 0 ? -1 : 1),
      at = new THREE.Vector3(),
      toScreen = (p) => {
        at.set(...p).applyMatrix4(dog.group.matrixWorld).project(camera);
        return area.toBox(at);
      };
    return Object.fromEntries(Object.entries(lines).map(([part, line]) => [part, line.map(toScreen)]));
  }

  const quality = keepSmooth(() => dog, {
    redraw,
    warm: (level) => dog.warm(level, camera, scene),
    signal: stopping.signal,
    isCrowded: () => dog.isCrowded(),
  });

  function makeServices() {
    const made = createServices({ scene, floor, getDog: () => dog });
    made.setRadius(radius);
    return made;
  }

  /** 한꺼번에 만들면 화면이 멈춰서 하나씩 만든다 */
  function* scenesToTry() {
    yield dog.tongueSample();
    yield* play.sceneSamples(makeServices);
  }

  /** 여러 마리가 있는 들판에서는 속도를 따로 잰다 */
  const pace = () => outing?.party?.quality ?? quality;

  function tick(now) {
    const ms = last ? now - last : 16;
    last = now;
    if (!outing) controls.update();
    if (still && !dirty) return;
    dirty = false;
    const { turn, grow } = view.step(ms / 1000, still);
    const rise = dog.headwear.rise / dog.length;
    headroom = still || Math.abs(rise - headroom) < 0.002 ? rise : headroom + (rise - headroom) * (1 - Math.exp(-ms / 180));
    applyZoom();
    if (!still && !outing) dog.motion.nudge(turn, grow); // 귀와 꼬리가 돌리는 쪽보다 늦게 따라오게
    draw(still ? 0 : ms / 1000);
    outing?.finish();
    if (!still && !busy) pace().measure(ms, now);
    if (dog.strands !== strands) {
      strands = dog.strands;
      onStrandsChange(strands);
    }
  }

  function run() {
    last = 0;
    pace().reset();
    renderer.setAnimationLoop(dog && !document.hidden ? tick : null);
  }
  document.addEventListener("visibilitychange", run);

  /** 옷을 입히거나 미용하는 동안 느려진 것을 버벅임으로 세지 않는다 */
  async function whileBusy(work) {
    busy++;
    try {
      return await work();
    } finally {
      busy--;
      last = 0;
      pace().reset();
      redraw();
    }
  }

  // 미용 카드에 넣을 그림을 찍는 데 쓰는, 지금 강아지의 주소와 치수와 특징
  let sitter = null;
  const album = createAlbum({ renderer, environment: environment.texture, key, refresh: () => draw(0) }, () => sitter);
  function sitFor(next) {
    if (JSON.stringify({ ...sitter, ...next }) === JSON.stringify(sitter)) return;
    sitter = { ...sitter, ...next };
    album.forget();
  }

  /** 동작을 끝내고 네 발로 서 있는 자세가 될 때까지 시간을 미리 돌린다. */
  function settle() {
    dog.motion.play(null);
    dog.motion.calmSway();
    dog.salon.update(Infinity); // 털이 바뀌는 중이면 다 바뀐 모습으로
    for (let i = 0; i < 60; i++) dog.motion.update(1 / 30);
  }

  return {
    /** 처음부터 닮은 모습으로 나타나게 치수와 특징도 함께 받는다. */
    async load(baseUrl, size, look = null) {
      sitter = { baseUrl, size, look };
      const loaded = await loadDog(renderer, baseUrl, stopping.signal);
      loaded.planOutfits(coming); // 치수를 받으면 바로 만들기 시작한다
      loaded.setFit(size);
      loaded.setLook(look);
      await loaded.warmBody(camera, scene).catch(() => {}); // 처음 그릴 때 셰이더를 만드느라 화면이 멈추지 않게 한다. 못 하면 처음 그릴 때 준비한다
      if (stopping.signal.aborted) { loaded.dispose(); return; }
      dog = loaded;
      dog.onRedraw = redraw;
      dog.planOutfits(coming); // 셰이더를 준비하는 사이에 바뀌었을 수 있다
      scene.add(dog.group);
      lookFrom(startDirection());
      play.attach();
      watch();
      resize();
      run();
      dog.warmClothes(camera, scene).catch(() => {}); // 못 하면 처음 입힐 때 준비한다
    },
    /** 강아지 파일에 적힌 그 품종의 보통 치수(cm). 없으면 null */
    usualSize: () => dog?.breed.cm ?? null,
    /** 지금 나온 몸을 잰 치수(cm). 모르던 치수도 짐작한 값으로 들어 있다 */
    measured: () => dog?.cm ?? null,
    /** 치수(cm)에 맞춰 몸 모양을 바꾼다. 모르는 값은 null */
    setSize(size) {
      sitFor({ size });
      dog.setFit(size);
      frame();
    },
    /** 특징 값(DogLook)에 맞춰 귀, 털 색, 곱슬함, 비율을 바꾼다. null이면 기본 강아지 */
    setLook(look) {
      sitFor({ look });
      dog.setLook(look);
      frame();
    },
    /** 옷(DogOutfit)을 입힌다. null이면 벗는다. 다 입혔으면 true, 그사이 다른 옷을 골랐으면 false를 준다. */
    wear: (outfit) => whileBusy(() => dog.wear(outfit)),
    /** 컷(groom/cuts.js)대로 털을 자른다. null이면 원래 털. 새 털로 바꿨으면 { short 털이 짧아 모양이 덜 나온 정도 }, 그사이 다른 컷을 골랐으면 null을 준다. */
    async groom(cut) {
      const done = await whileBusy(() => dog.salon.groom(cut, !still));
      if (done && cut?.act) this.react(cut.act); // 씻기거나 빗기는 손질은 몸짓으로도 보여 준다
      return done;
    },
    /** 견종과 털의 생김새 { kind, curl, mm }(groom/describe.js) */
    describe: () => dog.salon.describe(),
    /** 컷(groom/cuts.js의 이름. null이면 원래 모습)마다 이 강아지가 그 컷을 한 그림을 찍어 onPicture(이름, { picture, short })로 하나씩 알린다. 찍어 둔 그림은 다시 쓴다. */
    async photograph(ids, onPicture, signal) {
      const stop = AbortSignal.any([signal, stopping.signal]);
      await whileBusy(() => album.take(ids, onPicture, stop));
      if (!stop.aborted) dog.salon.prepare(ids.filter(Boolean).map((id) => CUTS[id]));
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
      play.setStill(on);
      if (still) { settle(); quality.finest(() => still); }
      last = 0;
      redraw();
    },
    /**
     * 강아지를 다른 칸(there)으로 옮겨 처음 각도로 가만히 세운다. 원래 칸에는 지금 모습을 그림으로 남긴다.
     * @param productId 그 칸에서 보여 줄 상품. 다른 상품을 입고 있으면 벗고 간다
     */
    lend(there, productId) {
      this.leaveField();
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
    /** 화면을 꽉 채운 칸(there)에 푸른 들판을 펼치고, 누른 곳으로 뛰어다니게 한다. 원래 칸에는 지금 모습을 그림으로 남긴다. toys = 공과 터그 줄도 놓을지. walk = 산책 모임의 들판이면 { spot, onFrame }(../walk/party.js). 나갔으면 true */
    async enterField(there, { toys = false, walk = null } = {}) {
      const mine = ++outings;
      const [field, games, party] = await Promise.all([loadField(), toys ? loadGames() : undefined, walk ? loadParty() : undefined]);
      const cannot = () => mine !== outings || stopping.signal.aborted || !dog || still || away || outing;
      if (cannot()) return false;
      const land = field(scene, { around: Boolean(walk) });
      await renderer.compileAsync(land.group, camera, scene).catch(() => {}); // 셰이더를 미리 준비해, 펼칠 때 멈추지 않게 한다. 못 하면 처음 그릴 때 준비한다
      if (cannot()) {
        land.dispose();
        return false;
      }
      draw(0);
      const standIn = standInFor(renderer.domElement);
      renderer.domElement.replaceWith(standIn);
      const { level } = dog, home = box, from = camera.position.clone().sub(controls.target), unzoom = view.restart();
      outing = createOuting({
        scene, camera, dog, play, land, games,
        walk: party && (() => party({ renderer, scene, camera, element: renderer.domElement, dog, play, land, redraw, signal: stopping.signal, options: walk })),
      });
      // 털의 굵기를 정하는 그림의 높이(점의 수). 돌아가는 동안에는 원래 칸에서 보던 굵기로 이어진다
      outing.dots = () => {
        const field = area.height * area.pixels, half = (fov) => Math.tan(THREE.MathUtils.degToRad(fov / 2));
        return outing.homing === null ? field : THREE.MathUtils.lerp(field, ((home.clientHeight * area.pixels * half(camera.fov)) / half(LENS)) * view.zoom, outing.homing);
      };
      outing.view = () => {
        standIn.style.visibility = "hidden"; // 돌아가는 강아지와 겹쳐 보이지 않게
        unzoom();
        spread();
        const target = new THREE.Vector3(0, radius * EYE_LEVEL, dog.feetZ);
        return { eye: from.clone().setLength(radius / Math.sin(THREE.MathUtils.degToRad(LENS / 2))).add(target), target, radius, lens: () => lensOf(home) };
      };
      outing.back = () => {
        dog.setLevel(level);
        unzoom();
        lookFrom(from);
        standIn.remove();
        moveTo(home);
      };
      dog.motion.play(null);
      dog.setDisc(99);
      moveTo(there);
      quality.reset();
      return true;
    },
    /** 산책 모임의 들판에 나가 있는 동안의 친구들(../walk/party.js). 아니면 null */
    get party() { return outing?.party ?? null; },
    /** 들판에서 원래 칸으로 바로 돌아온다. 들판 칸에는 마지막 모습을 그림으로 남겨, 서서히 지울 수 있게 한다. */
    leaveField() {
      outings++;
      if (!outing) return;
      if (outing.homing === null) {
        draw(0);
        renderer.domElement.before(standInFor(renderer.domElement));
      }
      const { back } = outing;
      outing.dispose();
      outing = null;
      floor.show(1);
      back();
      quality.reset();
      onLeft();
    },
    /** 들판이 걷히고 강아지가 받침 위에 서며 원래 칸으로 이어진다. 다 돌아오면 끝난다 */
    comeBack() {
      if (!outing || still) {
        this.leaveField();
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        onLeft = resolve;
        outing.goHome(outing.view(), () => this.leaveField());
      });
    },
    /** 강아지를 끌면 쓰다듬을지. 끄면 끄는 대로 돌아간다 */
    letPet(on) { play.letPet(on); },
    /** 3D를 만드는 동안 돌던 사진(picture)을 뛰어넘으며 나온다. turn = 사진이 돈 바퀴 수 */
    async enter(picture, turn) {
      if (still || away || outing) return;
      dog.motion.hidden = true; // 사진 뒤에 숨어 있다가 나온다
      try {
        play.enter(await makeEntrance(picture, turn, { scene, camera, motion: dog.motion, radius, feetZ: dog.feetZ }));
      } catch {
        dog.motion.hidden = false; // 사진을 못 읽으면 그냥 나타난다
      }
      redraw();
    },
    /** 장바구니에 담았을 때: 하트가 올라오며 방방 뛴다 */
    cheer() { feedNo++; if (!still) play.cheer(); },
    /** 판정에 맞는 몸짓: "spin"(맞음) "wriggle"(작음) "loose"(큼) "puzzled"(확인 못 함) */
    react(name) { feedNo++; if (!still) play.react(name); },
    /**
     * 음식을 앞에 떨어뜨려 냄새를 맡게 한다. 다 먹거나 그만두거나 다른 음식을 놓으면 끝난다.
     * @param look 음식의 종류와 원료 { kind, tone }(foods.js)
     * @param reaction 냄새를 맡은 다음: "sniff"(먹는다) "refuse"(고개를 돌린다) "puzzled"(갸웃한다)
     */
    async feed(look, reaction) {
      const mine = ++feedNo, createMeal = await loadMeal();
      if (mine === feedNo && dog && !still && !away && !outing) await play.feed(createMeal, look, reaction);
    },
    stopFeeding() { feedNo++; play.stopFeeding(); },
    /** 곧 입힐 옷(DogOutfit)을 입히지 않고 만들어만 둔다. 다 되면 끝난다 */
    prepare: async (outfit) => dog.prepare(outfit, camera, scene, tryOut),
    /** 뛸 때 나오는 혀와 하트, 서비스 장면의 소품을 그릴 준비를 미리 한다 */
    async prepareScenes() {
      await loadServices();
      const mine = dog;
      for (const one of dog ? scenesToTry() : []) {
        await renderer.compileAsync(one, camera, scene);
        if (stopping.signal.aborted || dog !== mine) return;
        await tryOut(one, false);
      }
    },
    /** 털을 다 늘리고 하던 몸짓도 끝나서 가만히 서 있을 때까지 기다린다. 털은 until(performance.now()의 시각)까지만 기다린다 */
    async untilCalm(signal, until) {
      const isReady = () => play.isCalm && (still || quality.isSettled || performance.now() > until);
      while (!signal.aborted && !isReady()) await new Promise((next) => { setTimeout(next, 100); });
    },
    /** 서비스를 차례로 보여 주기 시작하고 끝낸다 */
    setShow(on) { play.setShow(on); redraw(); },
    /** 서비스 장면("walk" "vet" "hotel")의 소품과 자세를 보여 준다. null이면 치우고 평소 모습으로 돌아간다 */
    async showService(name) {
      const mine = ++serviceNo;
      await loadServices();
      if (mine !== serviceNo || !dog || (name && (still || away || outing))) return;
      play.showService(makeServices, name);
    },
    /** 기기에 맞춰 털 수가 바뀔 때 알려 준다. */
    onStrands(callback) { onStrandsChange = callback; },
    dispose() {
      this.leaveField(); // 들판에 나가 있는 동안 치워도, 들판을 열어 둔 쪽이 나중에 부르는 leaveField가 없어진 칸을 찾지 않게 먼저 돌아온다
      stopping.abort();
      album.forget();
      renderer.setAnimationLoop(null);
      document.removeEventListener("visibilitychange", run);
      watcher.disconnect();
      view.dispose();
      controls.dispose();
      play.dispose();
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

/** 들판과 먹이기는 처음 쓸 때 불러온다. */
const loadField = () => import("./field.js").then(({ createField }) => createField);
const loadParty = () => import("../walk/party.js").then(({ createParty }) => createParty);
const loadMeal = () => import("./meal.js").then(({ createMeal }) => createMeal);
let createServices; // 서비스 장면을 처음 보일 때 불러온다
const loadServices = async () => { ({ createServices } = await import("./services.js")); };
const loadGames = () => import("./games.js").then(({ createGames }) => createGames);

function startDirection() {
  const [yaw, pitch] = START.map(THREE.MathUtils.degToRad);
  return new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - pitch, yaw);
}
