// 소매 없는 옷의 앞다리 구멍을 감싸는 테두리(바이어스). 옷감의 끝을 말아 감싸서 두께가 보인다.
import { clamp, COLS, mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart } from "./trims.js";

const AROUND = 72; // 구멍을 도는 칸 수
const WIDE = 0.009; // 테두리의 폭(m)
const STEPS = 5; // 폭을 나눠 옷 겉면을 재는 칸 수
const LEAST = 2; // 천이 좁은 배 가운데에서도 테두리는 이만큼(STEPS 가운데)은 남는다
const FLUFFY = 1.35; // 양털 테두리는 이만큼 넓다
const GAP = 0.45; // 이보다 넓은 각도(라디안)에 천이 없으면 테두리를 놓을 자리가 없는 것으로 본다
const SOFT = [
  [1, 1.6],
  [2, 0.9],
  [3, 0.3],
]; // 이웃한 점과 고르게 하는 무게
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

/**
 * @param cloth tube.js가 만든 겉면. arms = 앞다리 구멍(armholes.js)
 * @param trim 목과 밑단에 쓰는 테두리 옷감의 결(material.trim). 없으면 몸판의 결
 */
export function bindArmholes(body, { spot, hole, arms, sAt, fabric }, trim) {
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
    for (const [share, up, lip, shade] of PROFILE) {
      for (let k = 0; k <= AROUND; k++) {
        const { p, up: out, s, c } = between(rings, k % AROUND, share * widths[k % AROUND]),
          side = inner[k % AROUND];
        part.pos.push(...p.map((v, a) => v + side[a] * facing * lip * high + out[a] * up * high));
        part.uv.push(...fabric.trim(lengths[k] * 100, share * wide * 100 + 0.3));
        part.edge.push(shade, 9);
        part.tint.push(0, 0, 0, 0);
        part.s.push(s);
        part.c.push(c);
      }
    }
    part.flip = facing > 0;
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

/** 구멍의 가장자리에서 옷감 쪽으로 far만큼 떨어진 선을 같은 간격의 각도로 AROUND개 나눈 점. 그만한 천이 없는 곳은 null. p = 자리, up = 겉을 보는 방향, s·c = 뼈를 읽을 몸의 자리 */
function outline({ leg, front, back, mid, half }, far, { spot, hole, arms, sAt, body }) {
  const { away, along } = arms,
    found = [],
    mine = (e) => away[e] * leg.side > 0;
  const meet = (e, f) => {
    if (hole[e] > far === hole[f] > far || !mine(e) || !mine(f)) return;
    const t = (hole[e] - far) / (hole[e] - hole[f]),
      [p, q] = [spot(e), spot(f)],
      [pu, qu] = [spot(e, 0.004), spot(f, 0.004)],
      y = mix(along[e], along[f], t),
      x = mix(away[e], away[f], t) * leg.side - mid;
    found.push({
      angle: Math.atan2(x / half, y / (y > 0 ? front : back)),
      p: p.map((v, a) => mix(v, q[a], t)),
      up: p.map((v, a) => mix(pu[a] - v, qu[a] - q[a], t)),
      s: sAt ? mix(sAt[e], sAt[f], t) : 0,
      c: mix(e % COLS, f % COLS, t),
    });
  };
  for (let e = 0; e < hole.length; e++) {
    if (e % COLS < COLS - 1) meet(e, e + 1);
    if (e + COLS < hole.length) meet(e, e + COLS);
  }
  if (found.length < 8) return Array(AROUND).fill(null);
  found.sort((a, b) => a.angle - b.angle);
  const full = 2 * Math.PI,
    points = [found.at(-1), ...found, found[0]].map(({ angle, p, up, s, c }, k, all) => ({
      angle: angle + (k ? (k === all.length - 1 ? full : 0) : -full),
      row: [...p, ...up, s, c],
    }));
  let next = 1;
  const rows = Array.from({ length: AROUND }, (_, k) => {
    const goal = (k / AROUND) * full - Math.PI;
    while (points[next].angle < goal) next++;
    const [a, b] = [points[next - 1], points[next]],
      gap = b.angle - a.angle;
    if (far && gap > GAP) return null;
    return a.row.map((v, n) => mix(v, b.row[n], (goal - a.angle) / (gap || 1)));
  });
  return rows.map((row, k) => {
    if (!row) return null;
    // 옷감의 칸 때문에 생긴 잔굴곡을 편다
    const sum = row.map((v) => v * 2);
    let all = 2;
    for (const [step, w] of SOFT)
      for (const near of [rows[(k + step) % AROUND], rows[(k - step + AROUND) % AROUND]]) {
        if (!near) continue;
        all += w;
        near.forEach((v, n) => (sum[n] += v * w));
      }
    const [x, y, z, ux, uy, uz, s0, c0] = sum.map((v) => v / all),
      p = [x, y, z],
      up = unit([ux, uy, uz]);
    if (sAt) return { p, up, s: s0, c: c0 };
    const [s, c] = body.polar(...p);
    return { p, up, s: clamp(s, 0, body.total), c: c % COLS };
  });
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
