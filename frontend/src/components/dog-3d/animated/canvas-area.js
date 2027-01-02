// 그림이 그려지는 넓이. 강아지가 있는 칸보다 넓게 그려서, 강아지와 받침이 칸 밖으로 나가도 네모나게 잘리지 않게 한다.
// 넘어가도 되는 데까지를 칸을 감싼 요소에 data-dog-room으로 적는다. 적은 곳이 없으면 칸 안에만 그린다.
// 넓을수록 느려지므로 지금 나와 있는 것이 다 들어갈 만큼만 넓힌다.
const STEP = 80; // 이만큼(px)씩 넓히고 좁힌다. 강아지가 움직일 때마다 넓이를 바꾸면 화면이 끊긴다
const SPARE = 24; // 가장자리에 남겨 두는 여유(px)
const NARROW_AFTER = 2; // 이만큼(초) 계속 남으면 다시 좁힌다
const SIDES = ["left", "top", "right", "bottom"];

/** 폭 width, 높이 height인 칸에 맞춰 만든 렌즈를, 네 쪽으로 spill([왼쪽, 위, 오른쪽, 아래] px)만큼 넓힌 그림에 맞게 고친다. 칸 안의 모습은 그대로다 */
export function widen(lens, width, height, [left, top, right, bottom]) {
  const w = width + left + right, h = height + top + bottom;
  lens[0] *= width / w;
  lens[8] = (lens[8] * width + (right - left)) / w;
  lens[5] *= height / h;
  lens[9] = (lens[9] * height + (top - bottom)) / h;
}

export function createCanvasArea(renderer, camera) {
  const canvas = renderer.domElement;
  canvas.style.position = "absolute";
  canvas.style.maxWidth = "none";
  let box = null; // 강아지가 있는 칸. canvas가 이 안에 있다
  let width = 0, height = 0, pixels = 1;
  let most = [0, 0, 0, 0]; // 칸에서 왼쪽·위·오른쪽·아래로 넘어가도 되는 거리(px)
  let spill = [0, 0, 0, 0]; // 지금 넘어가서 그리는 거리
  let spareFor = 0;

  function resize() {
    const [left, top, right, bottom] = spill;
    renderer.setPixelRatio(pixels);
    renderer.setSize(Math.round(width + left + right), Math.round(height + top + bottom));
    canvas.style.left = `${-left}px`;
    canvas.style.top = `${-top}px`;
  }

  return {
    get width() { return width; },
    get height() { return height; },
    get pixels() { return pixels; },
    /** 그림 전체의 높이(px) */
    get fullHeight() { return height + spill[1] + spill[3]; },
    /** 그리는 칸을 바꾼다. there = 강아지가 있을 칸 */
    moveTo(there, { pixelRatio }) {
      box = there;
      pixels = pixelRatio;
      box.append(canvas);
      spill = [0, 0, 0, 0];
      width = height = 0;
    },
    /** 칸의 크기와 자리를 다시 잰다. 칸이 안 보이면 false */
    measure() {
      width = box.clientWidth;
      height = box.clientHeight;
      if (!width || !height) return false;
      const at = box.getBoundingClientRect(), room = box.closest("[data-dog-room]")?.getBoundingClientRect() ?? at;
      most = [at.left - room.left, at.top - room.top, room.right - at.right, room.bottom - at.bottom].map((far) => Math.max(0, Math.floor(far)));
      spill = spill.map((far, i) => Math.min(far, most[i]));
      resize();
      return true;
    },
    /** 칸에 맞춰 만든 렌즈를 넓힌 그림에 맞게 고친다. 칸 안의 모습은 그대로다 */
    widenLens() {
      widen(camera.projectionMatrix.elements, width, height, spill);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
    /** 화면에 찍힌 자리(-1~1)를 칸의 왼쪽 위에서부터의 px로 */
    toBox: ({ x, y }) => [((x + 1) / 2) * (width + spill[0] + spill[2]) - spill[0], ((1 - y) / 2) * (height + spill[1] + spill[3]) - spill[1]],
    /** 칸의 왼쪽 위에서부터 [왼쪽, 위, 오른쪽, 아래](px)까지 다 보이게 넓힌다. 넓이를 바꿨으면 true. keeps = 곧 다시 넓혀야 해서 좁히지 않을지 */
    cover([left, top, right, bottom], seconds, keeps = false) {
      const wanted = [-left, -top, right - width, bottom - height].map((far, i) => Math.min(most[i], Math.max(0, Math.ceil((far + SPARE) / STEP) * STEP)));
      const isShort = wanted.some((far, i) => far > spill[i]), isSpare = wanted.some((far, i) => far < spill[i]);
      spareFor = isSpare && !isShort && !keeps ? spareFor + seconds : 0;
      if (!isShort && spareFor < NARROW_AFTER) return false;
      spill = isShort ? spill.map((far, i) => Math.max(far, wanted[i])) : wanted;
      spareFor = 0;
      resize();
      return true;
    },
    /** 시험용: 지금 그리는 넓이 */
    get spill() { return Object.fromEntries(SIDES.map((side, i) => [side, spill[i]])); },
  };
}
