// 들판 나들이: 강아지를 뒤따라가는 카메라와 들판을 맡는다. 뛰어다니고 노는 동작은 games.js가 한다.
// 돌아갈 때는 강아지를 그대로 둔 채 풀이 눕고 들판이 걷히며, 카메라가 원래 보던 자리로 옮겨 가고, 발밑에 받침이 나타난다.
import * as THREE from "three";
import { mix, step } from "./acts.js";

// 길이는 모두 보통 강아지 기준(m)이고, 강아지 크기(motion.scale)만큼 늘리거나 줄인다.
const LENS = 34; // 세로로 보이는 각도
const BEHIND = 2.5; // 강아지에서 카메라까지
const ABOVE = 0.78; // 카메라 높이
const LOOK = 0.24; // 바라보는 높이. 강아지가 있을 칸의 가운데에 온다
const FOLLOW = 3.2; // 강아지를 따라가는 빠르기
const WIDE = 1.05; // 칸의 폭에 담는 길이: 강아지와 양옆에 놓인 장난감
const TALL = 0.86; // 칸의 높이에 담는 길이
const HALF_DOG = 0.34; // 강아지 길이의 절반. 이만큼은 칸 안에 남게 따라간다
const SETTLE = 6; // 칸이 옮겨 갈 때 따라가는 빠르기
// 돌아가는 시간표(초)
const HOME = 1.15; // 카메라가 원래 자리로 가는 시간
const LAY = [0, 0.34]; // 풀이 눕는 동안
const CLEAR = [0.3, 0.85]; // 들판이 걷히는 동안
const PLATE = [0.34, 0.8]; // 받침이 나타나는 동안
const LATEST = 2; // 아무리 늦어도 이만큼 뒤에는 끝낸다

/**
 * @param {{ scene, camera, dog, play, area, isBack: boolean, field: typeof import("./field.js").createField, games: typeof import("./games.js").createGames }} parts
 */
export function createOuting({ scene, camera, dog, play, area, isBack, field, games }) {
  const { motion } = dog;
  const lens = camera.fov;
  const at = new THREE.Vector3(), goal = new THREE.Vector3(), point = new THREE.Vector3();
  const land = field(scene);
  let scale = 0; // 강아지가 있는 깊이에서 1m가 몇 px인지
  let isArriving = true; // 처음에 옆에서 뛰어 들어오는 동안은 카메라가 강아지에게 바짝 붙지 않는다
  camera.fov = LENS;
  let homing = null; // 돌아가는 동안 { t, view(원래 카메라), from(떠날 때의 카메라) }
  const veil = new THREE.Scene().add(new THREE.Mesh( // 들판을 옅게 만드는 막. 그려진 것의 색과 불투명도를 함께 줄인다
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { uClear: { value: 0 } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: "uniform float uClear; void main() { gl_FragColor = vec4(0., 0., 0., uClear); }",
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  )), [sheet] = veil.children;
  sheet.frustumCulled = false;

  const back = () => BEHIND * motion.scale;
  /** 그림의 높이가 high(px)이고 확대하지 않았을 때의 scale */
  const plain = (high) => high / 2 / Math.tan(THREE.MathUtils.degToRad(LENS / 2)) / back();
  const wanted = () => Math.min(plain(area.fullHeight), area.width / (WIDE * motion.scale), area.height / (TALL * motion.scale));
  const scaleAt = (p) => (scale * back()) / -point.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
  const fun = games({
    scene, motion: () => motion, axes: play.axes, mouth: play.mouth, onBone: play.onBone, onHearts: play.heart,
    halfWide: (p) => area.width / 2 / scaleAt(p),
    isSeen(p) {
      const [x, y] = area.toBox(point.copy(p).project(camera));
      return x > 0 && x < area.width && y > 0 && y < area.height;
    },
  });
  fun.resize();
  play.roam(fun, land.mark);
  if (isBack) motion.at.yaw = 0.85;
  else { // 왼쪽에서 뛰어 들어온다
    motion.at.x = -2.3 * motion.scale;
    motion.at.yaw = 1.45;
    at.set(motion.at.x * 0.4, 0, 0);
    fun.goTo(0, 0, false);
  }

  function fitLens() {
    if (homing) return lensHome();
    scale ||= wanted();
    camera.zoom = scale / plain(area.height);
    camera.aspect = area.width / area.height;
    camera.updateProjectionMatrix();
    area.widenLens();
  }

  /** 카메라의 자리를 바라보는 점, 방향, 거리로 나눈다. 강아지가 서 있는 자리가 0이다 */
  function split(eye, target) {
    const away = new THREE.Spherical().setFromVector3(eye.clone().sub(target));
    return { target, away };
  }
  const nearest = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
  /** 들판의 렌즈에서 원래 렌즈로 서서히 바꾼다 */
  function lensHome() {
    const { view, k } = homing, lens = camera.projectionMatrix.elements, home = view.lens();
    camera.aspect = area.width / area.height;
    camera.zoom = scale / plain(area.height);
    camera.updateProjectionMatrix();
    for (const i of [0, 5]) lens[i] = Math.exp(mix(Math.log(lens[i]), Math.log(home[i]), k));
    for (const i of [8, 9]) lens[i] = mix(lens[i], home[i], k);
    area.widenLens();
  }
  function moveHome(seconds) {
    const { motion: m } = dog;
    homing.t += seconds;
    const k = (homing.k = step(0, 1, homing.t / HOME)), { from, view } = homing, target = from.target.clone().lerp(view.target, k);
    const away = new THREE.Spherical(Math.exp(mix(Math.log(from.away.radius), Math.log(view.away.radius), k)), mix(from.away.phi, view.away.phi, k), mix(from.away.theta, view.away.theta, k));
    target.x += m.at.x;
    target.z += m.at.z;
    camera.position.setFromSpherical(away).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    land.grow(1 - step(...LAY, homing.t));
    sheet.material.uniforms.uClear.value = step(...CLEAR, homing.t);
    dog.setDisc(mix(3, 1, step(...PLATE, homing.t)) * view.radius, m.at.x, m.at.z);
    area.follow(seconds);
    lensHome();
    if (homing.t >= LATEST || (homing.t >= HOME && Math.abs(m.at.yaw) < 0.06)) homing.isDone = true;
  }

  return {
    fitLens,
    /**
     * 돌아가기 시작한다. view = 원래 칸에서 보던 카메라 { eye, target, radius(받침 반지름), lens(): 칸에 맞춘 렌즈 }. 다 돌아오면 onEnd
     */
    goHome(view, onEnd) {
      if (homing) return;
      const here = new THREE.Vector3(motion.at.x, 0, motion.at.z);
      const from = split(camera.position.clone().sub(here), at.clone().setY(LOOK * motion.scale).sub(here)), to = split(view.eye, view.target);
      to.away.theta = nearest(from.away.theta, to.away.theta);
      homing = { t: 0, k: 0, from, view: { ...view, ...to }, onEnd, isDone: false };
      fun.goHome();
    },
    get isHoming() { return Boolean(homing); },
    /** 돌아가기가 끝났으면 한 번 알린다. 그리기를 마친 뒤에 부른다 */
    finish() { if (homing?.isDone) homing.onEnd(); },
    /** 돌아가는 동안의 그리기: 들판, 막, 받침, 강아지 차례로 겹친다. drawFloor(불투명도, 옮겨 간 자리)로 받침을 그린다 */
    render(renderer, drawFloor) {
      const isBare = homing && homing.t > CLEAR[0];
      if (!isBare) return renderer.render(scene, camera);
      const clear = step(...CLEAR, homing.t), { group } = dog;
      if (clear < 1) {
        group.visible = false;
        renderer.render(scene, camera);
        renderer.render(veil, camera);
        group.visible = true;
      }
      renderer.clearDepth();
      drawFloor(step(...PLATE, homing.t), motion.at);
      renderer.clearDepth();
      land.group.visible = fun.toys.visible = false;
      renderer.render(scene, camera);
      land.group.visible = clear < 1;
      fun.toys.visible = clear < 1;
    },
    /** 털의 굵기를 정하는 그림의 높이(점의 수). 멀리 보일수록 작다 */
    get dots() { return (scale / plain(1)) * area.pixels; },
    update(seconds) {
      if (homing) return moveHome(seconds);
      const unit = motion.scale, ease = 1 - Math.exp(-seconds * FOLLOW);
      fun.focus(goal);
      at.lerp(goal, ease);
      if (fun.isFree) isArriving = false;
      if (!isArriving) { // 빨리 뛰어도 옆 칸 뒤로 가려지지 않게
        const room = Math.max(0.05 * unit, area.width / 2 / scale - HALF_DOG * unit);
        at.x = THREE.MathUtils.clamp(at.x, motion.at.x - room, motion.at.x + room);
      }
      camera.position.set(at.x, ABOVE * unit, at.z + BEHIND * unit);
      camera.lookAt(at.x, LOOK * unit, at.z);
      camera.updateMatrixWorld();
      area.follow(seconds);
      scale += (wanted() - scale) * (1 - Math.exp(-seconds * SETTLE));
      fitLens();
      const { ball, rope } = fun.spots();
      land.update(seconds, camera, motion.at, unit, [ball, rope[2], rope[9], rope[17]]);
    },
    dispose() {
      play.roam(null);
      fun.dispose();
      land.dispose();
      sheet.geometry.dispose();
      sheet.material.dispose();
      camera.fov = lens;
    },
  };
}
