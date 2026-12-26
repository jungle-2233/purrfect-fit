// 3D 강아지의 옆모습에서 다리·꼬리·머리·주둥이 비율을 잰다. 사진에서 잰 비율과 견주는 기준이다.
// 기준 숫자를 코드에 적지 않고 강아지 파일에서 재므로, 3D 파일을 바꾸면 기준도 저절로 바뀐다.
// 재는 방법은 tools/dog-model/src/dog_look/photo_ratio.py와 같다. 하나를 고치면 다른 하나도 똑같이 고친다.
import { fitDog, fitPos, LIMIT } from './fit.js';

export const PARTS = ['legs', 'tail', 'head', 'muzzle'];
const DOT = 1 / 600; // 그림 한 칸의 크기(m)
const LOOK_DOWN = (15 * Math.PI) / 180; // 사진은 대개 강아지보다 조금 위에서 찍는다
const STRANDS = 35000;
const SURE = 2; // 털이 이만큼은 겹쳐야 윤곽으로 본다. 삐져나온 한 올은 뺀다
const MIN_STEP = 0.05; // 배율을 바꿔도 이보다 덜 달라지면(털에 묻힌 꼬리) 사진에 맞출 수 없다
const OVER = 0.15; // 한계를 이만큼까지 넘은 배율은 한계값으로 쓴다
const NUDGE = 0.1; // 배율을 이만큼 바꿔 보고 얼마나 달라지는지 잰다

const sorted = (list) => Float64Array.from(list).sort();
function percentile(list, p) {
  const s = sorted(list), at = (s.length - 1) * p / 100, i = Math.floor(at);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (at - i);
}
const median = (list) => percentile(list, 50);

/** 옆에서 본 윤곽. x는 앞(머리) 쪽, y는 아래쪽으로 커진다. */
function silhouette({ meta, reach, skin, fur }, fit) {
  const cos = Math.cos(LOOK_DOWN), sin = Math.sin(LOOK_DOWN), half = 0.75 * Math.max(1, fit.scale), wide = Math.ceil((half * 2) / DOT);
  const seen = new Uint8Array(wide * wide);
  const flat = (p) => [(p[2] + half) / DOT, (half * 1.3 - p[1] * cos + p[0] * sin) / DOT];
  const dot = (p, much) => {
    const [x, y] = flat(p), i = Math.floor(y) * wide + Math.floor(x);
    if (x >= 0 && x < wide && i >= 0 && i < seen.length) seen[i] = Math.min(255, seen[i] + much);
  };
  const at = [];
  for (let i = 0; i < skin.pos.length; i += 3) at.push(fitPos(fit, [skin.pos[i], skin.pos[i + 1], skin.pos[i + 2]]));
  for (let i = 0; i < skin.idx.length; i += 3) {
    const [a, b, c] = [at[skin.idx[i]], at[skin.idx[i + 1]], at[skin.idx[i + 2]]];
    dot(a, SURE);
    dot([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], SURE);
  }
  const { K, lo, size } = meta, p = [0, 0, 0];
  for (let i = 0; i < Math.min(fur.n, STRANDS); i++) {
    const root = fitPos(fit, [0, 1, 2].map((k) => (fur.root[i * 4 + k] / 65535) * size[k] + lo[k])), long = (fur.root[i * 4 + 3] / 65535) * reach * fit.scale;
    for (let k = 1; k < K; k++) {
      const v = fur.pts[i * K + k];
      p[0] = root[0] + ((v & 511) / 255 - 1) * long; p[1] = root[1] + (((v >>> 9) & 511) / 255 - 1) * long; p[2] = root[2] + (((v >>> 18) & 511) / 255 - 1) * long;
      dot(p, 1);
    }
  }
  const top = new Int32Array(wide).fill(-1), bottom = new Int32Array(wide).fill(-1);
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) if (seen[y * wide + x] >= SURE) { if (top[x] < 0) top[x] = y; bottom[x] = y; }
  return { wide, top, bottom, on: (x, y) => seen[y * wide + x] >= SURE, flat };
}

/** 한 자세의 비율. 모두 몸통 길이로 나눈 값이고, muzzle만 눈가의 얼굴 두께로 나눈다. */
export function measureSide(dog, fit) {
  const { wide, top, bottom, on, flat } = silhouette(dog, fit);
  const bone = (name) => flat(fitPos(fit, dog.meta.bones.find((b) => b.name === name).at));
  const shoulder = bone('upperL')[0], hip = bone('thighL')[0], gap = shoulder - hip;
  const eye = [0, 0, 0]; let n = 0;
  for (let i = 0; i < dog.eye.length; i += 3) if (dog.eye[i] > 0) { for (let k = 0; k < 3; k++) eye[k] += dog.eye[i + k]; n++; }
  const [eyeX, eyeY] = flat(fitPos(fit, eye.map((v) => v / n)));
  const columns = (from, to) => { const out = []; for (let x = Math.floor(from); x < Math.floor(to); x++) if (top[x] >= 0) out.push(x); return out; };

  // 배(다리 사이)와 등 높이
  const trunk = columns(hip + gap * 0.25, hip + gap * 0.8), low = percentile(trunk.map((x) => bottom[x]), 30), thin = trunk.filter((x) => bottom[x] <= low);
  const belly = median(thin.map((x) => bottom[x])), back = median(thin.map((x) => top[x]));
  // 가슴 앞~엉덩이 뒤
  const y = Math.floor(back + (belly - back) * 0.82), solid = (x) => [-1, 0, 1].some((d) => on(x, y + d) || on(x + 1, y + d));
  let rear = Math.floor((shoulder + hip) / 2), front = rear;
  while (rear > 0 && solid(rear)) rear--;
  while (front < wide - 1 && solid(front)) front++;
  const body = front - rear;

  const foot = (from, to) => percentile(columns(from, to).map((x) => bottom[x]), 90);
  const legs = ((foot(shoulder - gap * 0.12, shoulder + gap * 0.15) + foot(hip - gap * 0.25, hip + gap * 0.1)) / 2 - belly) / body;

  const reach = [];
  for (let x = 0; x < hip + gap * 0.12; x++) for (let v = Math.max(0, top[x]); v <= bottom[x]; v++)
    if (on(x, v) && (v < back - 0.02 * body || (x < rear && v < belly))) reach.push(Math.hypot(x - rear - 0.08 * body, v - back - 0.06 * body));
  const tail = percentile(reach, 97) / body;

  const thickness = (from, to) => median(columns(from, to).map((x) => bottom[x] - top[x]));
  let nose = Math.ceil(shoulder);
  for (let x = nose; x < wide; x++) if (top[x] >= 0 && top[x] < belly) nose = x;
  const near = thickness(eyeX - 0.03 * body, eyeX + 0.03 * body), above = eyeY - Math.min(...columns(eyeX - 0.22 * body, nose).map((x) => top[x]));
  const head = (near + above + thickness(eyeX - 0.12 * body, eyeX + 0.1 * body)) / 3 / body;
  return { legs, tail, head, muzzle: (nose - eyeX) / near };
}

/** 이 강아지의 보통 크기에서 잰 비율과, 배율을 1 바꿀 때 달라지는 양 */
export function readBasis(dog, breed) {
  const usual = fitDog({}, {}, breed), base = measureSide(dog, usual), step = {};
  for (const k of PARTS) step[k] = (measureSide(dog, { ...usual, [k]: usual[k] + NUDGE })[k] - base[k]) / NUDGE;
  return { usual, base, step };
}

/**
 * 사진에서 잰 비율 → fitDog의 두 번째 값. 사진 비율이 나오게 하는 배율을 거꾸로 구한다.
 * 모형으로 낼 수 있는 범위(LIMIT)를 크게 벗어난 값은 잘못 잰 것으로 보고 빼서, 그 부분은 원래 모양을 쓰게 한다.
 */
export function toRatios(seen, { usual, base, step }) {
  const back = usual.want.backCm / fitDog().want.backCm, out = {};
  for (const k of PARTS) {
    if (typeof seen?.[k] !== 'number' || !(step[k] > MIN_STEP)) continue;
    const times = usual[k] + (seen[k] - base[k]) / step[k], near = Math.min(Math.max(times, LIMIT[k][0]), LIMIT[k][1]);
    if (Math.abs(times - near) <= OVER) out[k] = (near * usual.scale) / back;
  }
  return out;
}
