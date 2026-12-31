// 들판 나들이: 강아지를 뒤따라가는 카메라와 들판을 맡는다. 뛰어다니는 동작은 play.js의 roam이 한다.
// 돌아갈 때는 강아지를 그대로 둔 채 풀이 눕고 들판이 걷히며, 카메라가 원래 보던 자리로 옮겨 가고, 발밑에 받침이 나타난다.
import * as THREE from "three";
import { mix, step } from "./acts.js";

// 길이는 모두 보통 강아지 기준(m)이고, 강아지 크기(motion.scale)만큼 늘리거나 줄인다.
const LENS = 34; // 세로로 보이는 각도
const BEHIND = 2.5; // 강아지에서 카메라까지
const ABOVE = 0.78; // 카메라 높이
const LOOK = 0.3; // 바라보는 높이. 낮출수록 하늘이 많이 보인다
const FOLLOW = 3.2; // 강아지를 따라가는 빠르기
const EDGE = 0.97; // 화면의 끝(1)에 이만큼 다가가면 안 보이는 것으로 친다
// 돌아가는 시간표(초)
const HOME = 1.15; // 카메라가 원래 자리로 가는 시간
const LAY = [0, 0.34]; // 풀이 눕는 동안
const CLEAR = [0.3, 0.85]; // 들판이 걷히는 동안
const PLATE = [0.34, 0.8]; // 받침이 나타나는 동안
const LATEST = 2; // 아무리 늦어도 이만큼 뒤에는 끝낸다

/**
 * @param {{ scene, camera, dog, play, field: typeof import("./field.js").createField, games?: typeof import("./games.js").createGames, walk?: Function }} parts
 *   games를 주면 장난감도 놓인다. walk(land)를 주면 산책 모임의 들판이 된다(../walk/party.js). 카메라와 조종과 친구들을 거기서 맡는다
 */
export function createOuting({ scene, camera, dog, play, field, games, walk }) {
  const land = field(scene, { around: Boolean(walk) });
  const lens = camera.fov;
  const at = new THREE.Vector3();
  const { motion } = dog;
  camera.fov = LENS;
  land.group.visible = true;
  const point = new THREE.Vector3();
  const fun = games?.({
    scene, motion: () => motion, go: play.go, axes: play.axes, mouth: play.mouth, onBone: play.onBone, onHearts: play.heart,
    halfWide: (p) => -point.copy(p).applyMatrix4(camera.matrixWorldInverse).z / camera.projectionMatrix.elements[0],
    isSeen(p) {
      point.copy(p).project(camera);
      return point.z < 1 && Math.abs(point.x) < EDGE && Math.abs(point.y) < EDGE;
    },
  });
  const party = walk?.(land) ?? null;
  if (!party) play.roam(true, land.mark, fun);
  at.set(motion.at.x * 0.4, 0, motion.at.z);
  let homing = null; // 돌아가는 동안 { t, k(카메라가 옮겨 간 정도), from(떠날 때의 카메라), view(원래 카메라), onEnd, isDone }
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

  /** 카메라의 자리를 바라보는 점과, 거기서 떨어진 방향·거리로 나눈다. 강아지가 서 있는 자리가 0이다 */
  const split = (eye, target) => ({ target, away: new THREE.Spherical().setFromVector3(eye.clone().sub(target)) });

  function fitLens() {
    if (party) return party.fitLens();
    const home = homing?.view.lens(); // camera를 빌려 셈하므로 먼저 부른다
    camera.zoom = Math.min(1, camera.aspect * 1.15); // 세로로 긴 화면에서는 뒤로 물러난 만큼 넓게 본다
    camera.updateProjectionMatrix();
    if (!home) return;
    // 들판의 렌즈에서 원래 칸의 렌즈로 서서히 바꾼다
    const now = camera.projectionMatrix.elements;
    for (const i of [0, 5]) now[i] = Math.exp(mix(Math.log(now[i]), Math.log(home[i]), homing.k));
    for (const i of [8, 9]) now[i] = mix(now[i], home[i], homing.k);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function moveHome(seconds) {
    homing.t += seconds;
    const { t, from, view } = homing, k = (homing.k = step(0, 1, t / HOME)), target = from.target.clone().lerp(view.target, k);
    const away = new THREE.Spherical(Math.exp(mix(Math.log(from.away.radius), Math.log(view.away.radius), k)), mix(from.away.phi, view.away.phi, k), mix(from.away.theta, view.away.theta, k));
    target.x += motion.at.x;
    target.z += motion.at.z;
    camera.position.setFromSpherical(away).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    land.grow(1 - step(...LAY, t));
    sheet.material.uniforms.uClear.value = step(...CLEAR, t);
    dog.setDisc(mix(3, 1, step(...PLATE, t)) * view.radius, motion.at.x, motion.at.z);
    fitLens();
    homing.isDone = t >= LATEST || (t >= HOME && Math.abs(motion.at.yaw) < 0.06);
  }

  return {
    fitLens,
    party,
    /** 돌아가기 시작한다. view = 원래 칸에서 보던 카메라 { eye, target, radius(받침 반지름), lens(): 지금 그림에 맞춘 원래 칸의 렌즈 }. 다 돌아오면 onEnd */
    goHome(view, onEnd) {
      if (homing) return;
      const here = new THREE.Vector3(motion.at.x, 0, motion.at.z);
      const from = split(camera.position.clone().sub(here), new THREE.Vector3(at.x, LOOK * motion.scale, at.z).sub(here)), to = split(view.eye, view.target);
      to.away.theta = from.away.theta + Math.atan2(Math.sin(to.away.theta - from.away.theta), Math.cos(to.away.theta - from.away.theta)); // 가까운 쪽으로 돈다
      homing = { t: 0, k: 0, from, view: { ...view, ...to }, onEnd, isDone: false };
      play.leave();
    },
    /** 카메라가 원래 자리로 옮겨 간 정도(0~1). 돌아가는 중이 아니면 null */
    get homing() { return homing && homing.k; },
    /** 돌아가기가 끝났으면 알린다. 그리기를 마친 뒤에 부른다 */
    finish() { if (homing?.isDone) homing.onEnd(); },
    /** 들판과 강아지를 그린다. 돌아가는 동안에는 들판, 막, 받침, 강아지 차례로 겹친다. drawFloor(불투명도, 옮겨 간 자리)로 받침을 그린다 */
    render(renderer, drawFloor) {
      if (!homing || homing.t <= CLEAR[0]) return renderer.render(scene, camera);
      const isClear = homing.t >= CLEAR[1], { group } = dog;
      if (!isClear) {
        group.visible = false;
        renderer.render(scene, camera);
        renderer.render(veil, camera);
        group.visible = true;
      }
      renderer.clearDepth();
      drawFloor(step(...PLATE, homing.t), motion.at);
      renderer.clearDepth();
      land.group.visible = false;
      if (fun) fun.toys.visible = false;
      renderer.render(scene, camera);
      land.group.visible = !isClear;
      if (fun) fun.toys.visible = !isClear;
    },
    /** dots = 그림의 높이(점의 수) */
    update(seconds, dots) {
      if (homing) return moveHome(seconds);
      if (party) return party.update(seconds, dots);
      const unit = motion.scale;
      const ease = 1 - Math.exp(-seconds * FOLLOW);
      const goal = fun ? fun.focus(point) : motion.at;
      at.x += (goal.x - at.x) * ease;
      at.z += (goal.z - at.z) * ease;
      camera.position.set(at.x, ABOVE * unit, at.z + BEHIND * unit);
      camera.lookAt(at.x, LOOK * unit, at.z);
      camera.updateMatrixWorld();
      land.update(seconds, camera, motion.at, unit, fun?.spots);
    },
    dispose() {
      party?.dispose();
      play.roam(false);
      fun?.dispose();
      land.dispose();
      sheet.geometry.dispose();
      sheet.material.dispose();
      camera.fov = lens;
    },
  };
}
