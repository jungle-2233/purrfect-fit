// 소매 없는 옷의 앞다리 구멍을 감싸는 테두리(바이어스). 옷감의 끝을 말아 감싸서 두께가 보인다.
import { AROUND, outline } from "./edge.js";
import { mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const WIDE = 0.009; // 테두리의 폭(m)
const STEPS = 5; // 폭을 나눠 옷 겉면을 재는 칸 수
const LEAST = 2; // 천이 좁은 배 가운데에서도 테두리는 이만큼(STEPS 가운데)은 남는다
const EVEN = 2; // 앞뒤로 이만큼의 이웃과 고르게 한다
const FLUFFY = 1.35; // 양털 테두리는 이만큼 넓다
const HIGH = 0.0017; // 옷감 위로 도톰하게 올라오는 높이(m)
// 테두리를 자른 면: [구멍 끝에서 옷감 쪽으로 간 몫, 옷감에서 뜬 높이(HIGH의 몇 배), 구멍 안쪽으로 나온 거리(HIGH의 몇 배), 그늘]
const PROFILE = [
  [0, -2.4, 0.1, 0.5],
  [0, -1.1, 0.75, 0.7],
  [0, 0.1, 0.8, 0.95],
  [0.04, 0.8, 0.3, 1],
  [0.16, 1.1, 0, 1.04],
  [0.38, 1.35, 0, 1.04],
  [0.62, 1.35, 0, 1.02],
  [0.86, 1.1, 0, 0.96],
  [0.97, 0.6, 0, 0.8],
  [1, -1.4, 0, 0.55],
];

const SEWN = 6.6; // 테두리를 박은 줄(PROFILE의 번호)

/**
 * @param cloth tube.js가 만든 겉면. arms = 앞다리 구멍(armholes.js)
 * @param color 테두리가 옷감과 다른 색일 때 그 색(#rrggbb)
 * @param trim 목과 밑단에 쓰는 테두리 옷감의 결(material.trim). 없으면 몸판의 결
 */
export function bindArmholes(body, { spot, hole, arms, sAt, fabric }, trim, color) {
  const thick = trim === "fleece" ? FLUFFY : 1,
    wide = WIDE * Math.sqrt(body.scale) * thick,
    high = HIGH * thick,
    knit = trim && trim !== "mesh" ? 1 : 0;
  return arms.holes.map((arm) => {
    const ringAt = (far) => outline(arm, far, { spot, hole, arms, sAt, body }),
      edge = ringAt(0),
      middle = [0, 1, 2].map((a) => edge.reduce((sum, { p }) => sum + p[a] / AROUND, 0)),
      part = emptyPart(AROUND + 1, PROFILE.length, [knit, 0]),
      lengths = [0];
    for (let k = 1; k <= AROUND; k++)
      lengths.push(lengths[k - 1] + Math.hypot(...minus(edge[k % AROUND].p, edge[k - 1].p)));
    // 구멍의 가운데를 보는 방향
    const inner = edge.map(({ up }, k) => {
      const ahead = minus(edge[(k + 1) % AROUND].p, edge[(k + AROUND - 1) % AROUND].p);
      return unit(cross(ahead, up));
    });
    const facing = inner.reduce((sum, v, k) => sum + dot(v, minus(middle, edge[k].p)), 0) > 0 ? 1 : -1;
    const rings = [edge, ...Array.from({ length: STEPS }, (_, n) => ringAt((wide * (n + 1)) / STEPS))],
      widths = roomFor(rings);
    // 잴 천이 없는 자리는 가장자리에서 구멍의 바깥쪽으로 곧게 잇는다
    for (let n = 1; n <= LEAST; n++)
      rings[n] = rings[n].map(
        (at, k) =>
          at ?? { ...edge[k], p: edge[k].p.map((v, a) => v - (inner[k][a] * facing * wide * n) / STEPS) },
      );
    for (let n = 1; n <= STEPS; n++) rings[n] = even(rings[n], edge);
    for (const [share, up, lip, shade] of PROFILE) {
      for (let k = 0; k <= AROUND; k++) {
        const { p, up: out, s, c } = between(rings, k % AROUND, share * widths[k % AROUND]),
          side = inner[k % AROUND];
        part.pos.push(...p.map((v, a) => v + side[a] * facing * lip * high + out[a] * up * high));
        part.uv.push(...fabric.trim(lengths[k] * 100, share * wide * 100 + 0.3));
        part.edge.push(shade, 9);
        part.tint.push(...(color ? [...rgb(color), 0.5] : [0, 0, 0, 0]));
        part.s.push(s);
        part.c.push(c);
      }
    }
    part.flip = facing > 0;
    part.sewn = [Array.from({ length: AROUND + 1 }, (_, k) => [SEWN, k])];
    return part;
  });
}

/** 자리마다 테두리를 몇 칸(STEPS)까지 넓힐 수 있는지. 배 가운데처럼 천이 좁은 곳으로 갈수록 LEAST까지 서서히 좁아진다 */
function roomFor(rings) {
  const room = rings[0].map((_, k) => {
    let n = 0;
    while (n < STEPS && rings[n + 1][k]) n++;
    return Math.max(n, LEAST);
  });
  const near = (list, k, reach, pick) =>
    pick(Array.from({ length: reach * 2 + 1 }, (_, n) => list[(k + n - reach + AROUND) % AROUND]));
  const least = room.map((_, k) => near(room, k, 5, (list) => Math.min(...list)));
  return least.map((_, k) => near(least, k, 5, (list) => list.reduce((a, b) => a + b) / list.length));
}

/** 옷에서 잰 자리와 곧게 이은 자리가 만나는 곳에서 테두리가 꺾이지 않게, 가장자리에서 뻗은 방향을 이웃끼리 고르게 한다 */
function even(ring, edge) {
  const out = (k) => minus(ring[k].p, edge[k].p);
  return ring.map((at, k) => {
    if (!at) return at;
    const near = Array.from({ length: EVEN * 2 + 1 }, (_, n) => (k + n - EVEN + AROUND) % AROUND)
      .filter((j) => ring[j])
      .map(out);
    return { ...at, p: edge[k].p.map((v, a) => v + near.reduce((sum, to) => sum + to[a], 0) / near.length) };
  });
}

/** 가장자리에서 step칸(소수) 떨어진 자리 */
function between(rings, k, step) {
  const n = Math.min(STEPS - 1, step | 0),
    a = rings[n][k],
    b = rings[n + 1][k] ?? a,
    t = step - n;
  return {
    p: a.p.map((v, i) => mix(v, b.p[i], t)),
    up: a.up.map((v, i) => mix(v, b.up[i], t)),
    s: mix(a.s, b.s, t),
    c: mix(a.c, b.c, t),
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
