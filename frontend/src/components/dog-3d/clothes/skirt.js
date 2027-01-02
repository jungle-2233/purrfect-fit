// 치맛단: 옷의 밑단에 매단 주름 천. 등과 옆을 두르고, 엉덩이 위에 얹혀 옆으로 늘어진다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { keepOut } from "./settle.js";
import { unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const TOP = COLS / 2; // 등 가운데 칸
const HALF = 120; // 등 가운데에서 한쪽 끝까지 나눈 칸 수
const DOWN = 10; // 위에서 아래로 나눈 줄 수
const STEPS = 70;
const FAN = 0.55; // 빳빳한 치마가 옆으로 퍼지는 정도
const DROOP = 0.3; // 빳빳한 치마의 끝이 처지는 정도
const USUAL = 0.6; // 치마가 강아지 등의 이 몫보다 길면 큰 치마다
const FALL = 0.00045; // 한 걸음마다 빨라지는 거리(m)

/**
 * @param skirt { lengthCm, full 밑단이 허리의 몇 배로 넓은지, reach 배 쪽으로 가는 정도(1 = 배 가운데),
 *   flare 밖으로 뻗치는 정도, stiff 빳빳한 정도 0~1(0이면 천의 무게대로 늘어지고, 1이면 망사 치마처럼 부채꼴로 퍼진 채 선다), color 몸판과 다른 색, lace 몸판 대신 테두리 옷감의 결(material.trim)로 그린다. 사진에서 떼어 둔 치마(fabric.patch)가 있으면 그것을 두른다 }
 */
export function makeSkirt(body, skirt, { surface, share, lens, thick, fabric }) {
  const { lengthCm, full = 1.8, reach = 0.58, flare = 0.6, stiff = 0, color, lace = false } = skirt;
  const long = lengthCm / 100,
    S = body.scale,
    push = keepOut(body, thick + 0.0045),
    spare = Math.max(0, long - (body.fit.measured.backCm / 100) * USUAL), // 큰 치마의 남는 길이는 꼬리에 걸리지 않는 양옆으로 늘어진다
    tail = body.at(body.dog.meta.bones.find(({ name }) => name === "tail0").at),
    cols = HALF * 2 + 1,
    X = new Float64Array(cols * DOWN * 3),
    V = new Float64Array(X.length),
    rest = new Float32Array(cols), // 줄마다 위아래 점 사이의 길이
    base = [];
  // 1. 밑단에서 조금 위에 매단다. 배 쪽으로는 reach까지만 간다
  let last = 0;
  while (last < TOP && share(TOP - last) < reach) last++;
  for (let j = 0; j < cols; j++) {
    const q = j / HALF - 1,
      c = TOP + q * last,
      k = c | 0,
      y = mix(lens[k % COLS], lens[(k + 1) % COLS], c - k) - 0.006,
      from = surface.down(c, y, thick * 0.5 + 0.0008),
      before = surface.down(c, y - 0.006, thick * 0.5 + 0.0008),
      way = from.map((v, k) => v - before[k]),
      far = Math.hypot(...way) || 1,
      out = surface.down(c, y, 0.01).map((v, k) => (v - surface.down(c, y, 0)[k]) / 0.01),
      // 등 가운데는 꼬리 앞에서 끝난다
      free = Math.max(
        0.3 * long,
        (from[2] - tail[2]) * 1.1 + mix(0.6, 2.6, stiff) * Math.max(0, Math.abs(from[0]) - 0.012 * S) + spare * smooth(0.02 * S, 0.055 * S, Math.abs(from[0])),
      ),
      ends = Math.min(long * (1 - 0.94 * smooth(0.5, 1, Math.abs(q)) ** 1.4), free); // 배 쪽 끝은 밑단으로 둥글게 스며든다. 길게 남기면 끈처럼 늘어진다
    rest[j] = ends / (DOWN - 1);
    const aim = unit(way.map((v, k) => v / far + out[k] * flare)); // 매단 자리에서 천이 뻗는 방향
    base.push({ from, way: way.map((v) => v / far), out, ends, first: from.map((v, k) => v + aim[k] * rest[j]) });
    for (let i = 0; i < DOWN; i++)
      for (let k = 0; k < 3; k++) X[(i * cols + j) * 3 + k] = from[k] + aim[k] * rest[j] * i;
  }
  // 2. 천의 무게로 내려앉힌다. 위아래로는 늘어나지 않고, 옆으로는 밑단이 넓은 만큼 벌어질 수 있다
  const wide = Array.from({ length: cols - 1 }, (_, j) => dist(base[j].from, base[j + 1].from));
  const P = X.slice();
  for (let step = 0; step < STEPS; step++) {
    P.set(X);
    for (let o = cols * 3; o < X.length; o += 3) {
      V[o + 1] -= FALL * S;
      for (let k = 0; k < 3; k++) X[o + k] += V[o + k];
    }
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 1; i < DOWN; i++) {
        const open = mix(1, full, i / (DOWN - 1));
        for (let j = 0; j < cols; j++) {
          tie(X, i * cols + j, (i - 1) * cols + j, rest[j], i === 1 ? 1 : 0.5, 1);
          if (i > 1) tie(X, i * cols + j, (i - 2) * cols + j, rest[j] * 2, i === 2 ? 1 : 0.5, 0.25); // 빳빳함
          if (j) tie(X, i * cols + j, i * cols + j - 1, wide[j - 1] * mix(1, open, 0.55), 0.5, 0.3);
        }
      }
      base.forEach(({ first }, j) => {
        for (let k = 0; k < 3; k++) X[(cols + j) * 3 + k] = mix(X[(cols + j) * 3 + k], first[k], 0.5);
      });
      for (let n = cols; n < cols * DOWN; n++) push(X, n * 3, mix(0.4, 0.95, n / (cols * DOWN)), false); // 밑단은 누르지 않은 털 위에 얹힌다
    }
    for (let o = cols * 3; o < X.length; o++) V[o] = (X[o] - P[o]) * 0.86;
  }
  // 빳빳한 천은 매단 자리에서 부채꼴로 퍼지고, 끝으로 갈수록 조금만 처진다
  if (stiff > 0) {
    for (let j = 0; j < cols; j++) {
      const { from, way, out, ends } = base[j],
        q = j / HALF - 1,
        aside = unit(base[Math.min(cols - 1, j + 2)].from.map((v, k) => v - base[Math.max(0, j - 2)].from[k])),
        aim = unit(way.map((v, k) => v + out[k] * flare + aside[k] * q * (full - 1) * FAN));
      for (let i = 1; i < DOWN; i++) {
        const t = i / (DOWN - 1);
        for (let k = 0; k < 3; k++) {
          const stand = from[k] + aim[k] * ends * t * (1 - DROOP * t) - (k === 1 ? ends * DROOP * t * t : 0),
            o = (i * cols + j) * 3 + k;
          X[o] = mix(X[o], stand, stiff * (1 - spare / long)); // 길수록 천의 무게로 더 처진다
        }
      }
    }
    for (let pass = 0; pass < 3; pass++) for (let n = cols; n < cols * DOWN; n++) push(X, n * 3, 0.95, false);
  }
  // 3. 주름을 잡는다. 아래로 갈수록 깊다
  const part = emptyPart(cols, DOWN * 2 - 1, [lace ? 1 : 0, 1], { open: true, free: [] }),
    tint = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    hem = [],
    get = (i, j, k) => X[(clamp(i, 0, DOWN - 1) * cols + clamp(j, 0, cols - 1)) * 3 + k],
    along = [0];
  for (let j = 1; j < cols; j++) along.push(along[j - 1] + wide[j - 1]);
  for (let r = 0; r < part.rows; r++)
    for (let j = 0; j < cols; j++) {
      const i = r / 2,
        [a, b] = [Math.floor(i), Math.ceil(i)],
        p = [0, 1, 2].map((k) => (get(a, j, k) + get(b, j, k)) / 2),
        side = [0, 1, 2].map((k) => get(b, j + 2, k) - get(b, j - 2, k)),
        fall = [0, 1, 2].map((k) => get(b + 1, j, k) - get(b - 1, j, k)),
        n = [
          fall[1] * side[2] - fall[2] * side[1],
          fall[2] * side[0] - fall[0] * side[2],
          fall[0] * side[1] - fall[1] * side[0],
        ],
        l = Math.hypot(...n) || 1,
        t = r / (part.rows - 1),
        turn = along[j] / (0.0165 * S) + 0.3 * Math.sin(along[j] / (0.03 * S)),
        fold = Math.sin(turn * 2 * Math.PI),
        end = Math.min(1, (rest[j] * (DOWN - 1)) / (long * 0.5)), // 짧아진 끝은 주름도 얕다
        deep = 0.0052 * S * Math.sqrt(Math.max(0, full - 1)) * (1 + 0.7 * stiff) * t ** 0.7 * end,
        spot = p.map((v, k) => v + (n[k] / l) * (fold * deep + deep));
      part.pos.push(...spot);
      // 사진 속 치마는 등 쪽 절반이다. 배 쪽은 옆에서 되접어 두른다
      const q = (j / HALF - 1) * reach,
        across = 0.5 + (Math.abs(q) > 0.5 ? Math.sign(q) - q : q);
      part.uv.push(...(fabric.patch("skirt", clamp(across, 0, 1), (t * rest[j] * (DOWN - 1)) / long) ?? fabric.piece(along[j] * 100 * mix(1, full, 0.5) + 30, t * lengthCm)));
      part.edge.push(
        mix(1, 0.62 + 0.4 * (fold * 0.5 + 0.5), smooth(0, 0.35, t)) * mix(0.7, 1, smooth(0, 0.15, t)),
        9,
      );
      part.tint.push(...tint);
      const [s, c] = body.polar(...spot);
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
      part.free.push(0.45 * t);
      if (r === part.rows - 1) hem.push(spot);
    }
  return { parts: [part], rims: hem }; // 떠 있는 끝 밑으로 엉덩이가 보인다. 열린 가장자리로 알려야 그 밑의 살과 털을 지우지 않는다
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 점 a와 b를 rest만큼 떨어지게 당긴다. share = a가 움직이는 몫, 늘어났을 때만 되돌리려면 push를 작게 준다 */
function tie(X, a, b, rest, share, push) {
  const [o, q] = [a * 3, b * 3],
    dx = X[q] - X[o],
    dy = X[q + 1] - X[o + 1],
    dz = X[q + 2] - X[o + 2],
    l = Math.hypot(dx, dy, dz) + 1e-9,
    over = l - rest,
    m = (over / l) * (over > 0 ? 1 : push);
  X[o] += dx * m * share;
  X[o + 1] += dy * m * share;
  X[o + 2] += dz * m * share;
  X[q] -= dx * m * (1 - share);
  X[q + 1] -= dy * m * (1 - share);
  X[q + 2] -= dz * m * (1 - share);
}
