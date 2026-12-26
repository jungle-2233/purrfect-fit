// 옷감의 결. 니트의 코, 골지, 양털처럼 사진에는 안 담기는 올록볼록함을 작은 높이 그림으로 만들어 되풀이해 붙인다.
import { clamp, mix } from "./grid.js";

const SIZE = 256; // 결 그림 한 변(px). 가로세로가 끊김 없이 이어진다

/** 늘 같은 값이 나오는 난수(0~1) */
export function dice(seed) {
  let now = seed;
  return () => {
    now = (now * 16807) % 2147483647;
    return now / 2147483647;
  };
}
const hump = (x) => Math.sqrt(Math.max(0, 1 - x * x)); // 가운데가 둥글게 솟은 모양. x = -1~1
const wave = (x) => Math.sin(x * 2 * Math.PI);
const part = (x) => x - Math.floor(x);

/** 니트의 코: V자로 맞물린 실. x, y는 코의 개수 */
function stitch(x, y) {
  const lean = Math.abs(part(x) * 2 - 1); // 코의 가운데 0, 옆 1
  return Math.abs(wave(x)) ** 0.6 * (0.55 + 0.45 * Math.cos(2 * Math.PI * (y + 0.55 * lean)));
}

/** 겹쳐 놓인 둥근 덩어리. 뽀글뽀글한 양털 */
function lumps(count, small, big) {
  const random = dice(41),
    height = new Float32Array(SIZE * SIZE);
  for (let n = 0; n < count; n++) {
    const x = random() * SIZE,
      y = random() * SIZE,
      r = mix(small, big, random()) * SIZE,
      high = mix(0.55, 1, random());
    for (let i = Math.floor(y - r); i <= y + r; i++)
      for (let j = Math.floor(x - r); j <= x + r; j++) {
        const e = ((i + SIZE) % SIZE) * SIZE + ((j + SIZE) % SIZE);
        height[e] = Math.max(height[e], high * hump(Math.min(1, Math.hypot(i - y, j - x) / r)));
      }
  }
  return (x, y) => height[(((y * SIZE) | 0) % SIZE) * SIZE + (((x * SIZE) | 0) % SIZE)];
}

/** 가로와 세로로 번갈아 지나는 실. 실마다 굵기가 다르다 */
function woven(threads, uneven) {
  const random = dice(7),
    thick = Array.from({ length: threads * 2 }, () => mix(1 - uneven, 1, random()));
  return (x, y) => {
    const [a, b] = [x * threads, y * threads],
      over = ((a | 0) + (b | 0)) % 2 === 0,
      down = hump(part(a) * 2 - 1) * thick[a | 0] * (over ? 1 : 0.55),
      across = hump(part(b) * 2 - 1) * thick[threads + (b | 0)] * (over ? 0.55 : 1);
    return Math.max(down, across);
  };
}

/** 넓게 우는 얇은 천 */
function crinkle(x, y) {
  const bend = wave(x + 0.18 * wave(y * 2)) * 0.5 + wave(y * 2 + 0.3 * wave(x)) * 0.3;
  return 0.5 + 0.35 * (bend + 0.4 * wave(x * 3 + y * 2 + 0.2 * wave(y * 3)));
}

/** 꽈배기: 두 가닥이 번갈아 앞으로 나오고, 옆으로 세로줄 두 개와 안뜨기가 있다 */
function cable(x, y) {
  const at = (part(x) - 0.5) * 2, // -1~1
    swing = 0.17 * wave(y),
    lead = wave(y + 0.25),
    strand = (mid, over) => hump(clamp((at - mid) / 0.2, -1, 1)) * (0.8 + 0.2 * over),
    braid = Math.max(strand(swing, lead), strand(-swing, -lead)),
    side = Math.max(hump(clamp((Math.abs(at) - 0.56) / 0.09, -1, 1)), 0) * 0.7,
    purl = 0.22 + 0.12 * wave(x * 8) * wave(y * 10 + 0.25);
  return Math.max(braid * (0.82 + 0.18 * stitch(x * 8, y * 10)), side, purl);
}

/** 구멍이 엇갈려 뚫린 메쉬 */
function mesh(x, y) {
  const n = 12,
    row = Math.floor(y * n),
    dx = part(x * n + (row % 2) / 2) - 0.5,
    dy = part(y * n) - 0.5;
  return clamp((Math.hypot(dx, dy) - 0.2) / 0.12, 0, 1);
}

/**
 * 결의 종류. cm = 그림 한 장의 실제 크기, high = 도드라지는 정도, dark = 골이 어두운 정도,
 * shine = 매끈하게 빛나는 정도, fuzz = 가장자리가 보송하게 밝은 정도
 */
export const WEAVES = {
  plain: { cm: 4, high: 0, dark: 0, shine: 0, fuzz: 0.04, at: () => 1 },
  cotton: { cm: 1.6, high: 0.5, dark: 0.12, shine: 0, fuzz: 0.05, at: woven(24, 0.25) },
  nylon: { cm: 9, high: 0.9, dark: 0.05, shine: 0.16, fuzz: 0.03, at: crinkle },
  vinyl: { cm: 14, high: 0.5, dark: 0, shine: 0.42, fuzz: 0.02, at: crinkle },
  knit: { cm: 4, high: 1.5, dark: 0.42, shine: 0, fuzz: 0.12, at: (x, y) => stitch(x * 8, y * 10) },
  cable: { cm: 4.4, high: 3.2, dark: 0.4, shine: 0, fuzz: 0.12, at: cable },
  rib: {
    cm: 3,
    high: 1.8,
    dark: 0.45,
    shine: 0,
    fuzz: 0.1,
    at: (x, y) => Math.abs(wave(x * 3)) ** 0.7 * (0.85 + 0.15 * stitch(x * 12, y * 10)),
  },
  fleece: { cm: 4.5, high: 2.6, dark: 0.32, shine: 0, fuzz: 0.35, at: lumps(520, 0.03, 0.065) },
  wool: { cm: 5, high: 0.7, dark: 0.16, shine: 0, fuzz: 0.18, at: lumps(5200, 0.007, 0.02) },
  tweed: { cm: 3.2, high: 1.5, dark: 0.3, shine: 0, fuzz: 0.12, at: woven(18, 0.55) },
  mesh: { cm: 3.6, high: 0.8, dark: 0.75, shine: 0.02, fuzz: 0.03, at: mesh },
};

/** 결 두 가지를 그림 한 장에 담는다. 빨강 = 몸판, 초록 = 시보리(목, 소매 끝, 밑단 띠) */
export function weaveImage(body, trim) {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE; i++)
    for (let j = 0; j < SIZE; j++) {
      const [x, y, o] = [(j + 0.5) / SIZE, (i + 0.5) / SIZE, (i * SIZE + j) * 4];
      data[o] = clamp(WEAVES[body].at(x, y), 0, 1) * 255;
      data[o + 1] = clamp(WEAVES[trim].at(x, y), 0, 1) * 255;
      data[o + 3] = 255;
    }
  return { data, size: SIZE };
}

/** 셰이더에 넘길 값. cm = 무늬 그림의 가로와 세로가 실제로 몇 cm인지 */
export function grainOf(name, [wide, tall]) {
  const { cm, high, dark } = WEAVES[name];
  return [wide / cm, tall / cm, high, dark];
}
