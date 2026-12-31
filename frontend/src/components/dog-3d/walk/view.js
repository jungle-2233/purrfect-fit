// 3인칭 게임처럼 강아지를 따라다니는 카메라와 조종. WASD나 화살표로 가는 쪽을 정하고, 마우스를 움직이면 강아지 둘레로 돈다.
// 휴대폰에서는 옆으로 밀면 돌고, 땅을 누르면 그리로 뛰어간다.
import * as THREE from "three";

const rad = THREE.MathUtils.degToRad;
// 길이는 모두 보통 강아지 기준(m)이고, 강아지 크기만큼 늘리거나 줄인다
export const LENS = 36; // 세로로 보이는 각도
const FAR = 3.7; // 강아지에서 카메라까지
const LOOK = 0.52; // 바라보는 높이. 강아지보다 위를 봐서 강아지가 화면 아래쪽에 오고 하늘이 보인다
const PITCH = 14; // 내려다보는 각도
const PITCHES = [4, 52]; // 가장 낮게 볼 때와 가장 높이서 볼 때
const ZOOMS = [0.62, 1.7]; // 휠로 다가가고 물러나는 한계(FAR의 몇 배)
const FOLLOW = 6; // 강아지를 따라가는 빠르기
const TURN = 22; // 돌린 각도를 따라가는 빠르기
const PER_PX = { mouse: 0.0032, touch: 0.0065 }; // 1px 움직일 때 도는 각도(라디안)
const JUMP = 220; // 한 번에 이보다 많이(px) 움직였다고 오면 브라우저가 잘못 알려 준 것이다
const TAP = 8; // 이만큼(px) 안 움직이고 떼면 누른 것으로 친다
const WHEEL = 0.0011;
/** 글쇠의 자리(code)로 정해서 한글로 바뀌어 있어도 된다. [오른쪽, 앞] */
const KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const TYPING = "input, textarea, select, [contenteditable], dialog";

/** 누르고 있는 글쇠와 카메라가 있는 쪽(yaw)으로, 강아지가 갈 쪽(라디안)을 정한다. 안 눌렀거나 서로 반대면 null */
export function headingOf(codes, yaw) {
  let right = 0, ahead = 0;
  for (const code of codes) {
    right += KEYS[code][0];
    ahead += KEYS[code][1];
  }
  if (!right && !ahead) return null;
  return Math.atan2(right * Math.cos(yaw) - ahead * Math.sin(yaw), -right * Math.sin(yaw) - ahead * Math.cos(yaw));
}

/**
 * @param element 들판을 그리는 canvas
 * @param onTap (event) => void. 휴대폰에서 땅을 눌렀을 때
 */
export function createView({ element, camera, onTap }) {
  const at = new THREE.Vector3(), wanted = { yaw: 0, pitch: rad(PITCH), far: 1 }, now = { ...wanted };
  const held = new Set();
  let drag = null; // 누르고 있는 손가락이나 마우스 { id, x, y, moved }

  function turn(dx, dy, perPx) {
    wanted.yaw -= dx * perPx;
    wanted.pitch = Math.min(rad(PITCHES[1]), Math.max(rad(PITCHES[0]), wanted.pitch + dy * perPx));
  }
  const isLocked = () => document.pointerLockElement === element;
  function down(event) {
    if (event.button || drag || isLocked()) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
    element.setPointerCapture?.(event.pointerId);
  }
  function move(event) {
    if (isLocked()) {
      if (Math.abs(event.movementX) < JUMP && Math.abs(event.movementY) < JUMP) turn(event.movementX, event.movementY, PER_PX.mouse);
      return;
    }
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    Object.assign(drag, { x: event.clientX, y: event.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) });
    if (drag.moved > TAP) turn(dx, dy, PER_PX[event.pointerType === "mouse" ? "mouse" : "touch"]);
  }
  function up(event) {
    if (event.pointerId !== drag?.id) return;
    const isTap = drag.moved <= TAP;
    drag = null;
    if (!isTap) return;
    if (event.pointerType !== "mouse") return onTap(event);
    // 마우스를 들판에 가둬, 누르지 않고 움직이기만 해도 돌아가게 한다. Esc를 누르면 풀린다. 막힌 브라우저에서는 끌어서 돌린다
    try {
      element.requestPointerLock()?.catch?.(() => {});
    } catch { /* 끌어서 돌린다 */ }
  }
  const cancel = () => { drag = null; };
  function wheel(event) {
    event.preventDefault();
    wanted.far = Math.min(ZOOMS[1], Math.max(ZOOMS[0], wanted.far * Math.exp((event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY) * WHEEL)));
  }
  function press(event) {
    if (!KEYS[event.code] || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.(TYPING)) return;
    event.preventDefault(); // 화살표로 페이지가 움직이지 않게
    held.add(event.code);
  }
  const release = (event) => held.delete(event.code);
  const letGo = () => held.clear(); // 다른 창으로 가거나 글을 쓰기 시작하면 글쇠를 뗀 것을 알 수 없다
  const typing = (event) => { if (event.target.closest?.(TYPING)) letGo(); };

  const listen = [
    [element, "pointerdown", down], [element, "pointermove", move], [element, "pointerup", up], [element, "pointercancel", cancel],
    [element, "wheel", wheel, { passive: false }], [window, "keydown", press], [window, "keyup", release], [window, "blur", letGo], [document, "focusin", typing],
  ];
  for (const [on, name, act, options] of listen) on.addEventListener(name, act, options);

  return {
    /** 글쇠로 가려는 쪽(라디안). 안 눌렀으면 null */
    heading: () => headingOf(held, wanted.yaw),
    /** 카메라가 강아지의 어느 쪽에 있는지(라디안). 0이면 +z */
    get yaw() { return now.yaw; },
    /** 바라보는 자리를 바로 옮긴다 */
    jump(x, z) { at.set(x, 0, z); },
    get at() { return at; },
    /** 강아지(goal)를 따라간다. unit = 강아지 크기 */
    update(seconds, goal, unit) {
      const follow = 1 - Math.exp(-seconds * FOLLOW), spin = 1 - Math.exp(-seconds * TURN);
      at.x += (goal.x - at.x) * follow;
      at.z += (goal.z - at.z) * follow;
      for (const key of ["yaw", "pitch", "far"]) now[key] += (wanted[key] - now[key]) * spin;
      const far = FAR * now.far * unit, flat = Math.cos(now.pitch) * far, look = LOOK * unit * Math.min(1, now.far);
      camera.position.set(at.x + Math.sin(now.yaw) * flat, look + Math.sin(now.pitch) * far, at.z + Math.cos(now.yaw) * flat);
      camera.lookAt(at.x, look, at.z);
      camera.updateMatrixWorld();
    },
    dispose() {
      for (const [on, name, act, options] of listen) on.removeEventListener(name, act, options);
      if (isLocked()) document.exitPointerLock();
    },
  };
}
