// 몸통 가운데를 지나는 선. 엉덩이에서 머리 쪽으로 가며 같은 간격의 점과 방향을 담는다.
import { clamp, mix } from "./grid.js";

export const STEPS = 240;
const BEND = 0.6; // 선이 굽은 정도 × 등 쪽 살까지의 거리. 1이면 굽은 안쪽의 겉면이 한 점으로 모이고, 넘으면 뒤집혀 접힌다
const PASSES = 120;
const NEAR = 0.006; // 굽은 정도와 살까지의 거리를 잴 때 앞뒤로 보는 길이(m)

/**
 * 목이 가파르게 서는 강아지는 가운데 선이 목 뿌리에서 급하게 꺾여, 목 뒤의 옷감이 접히고 단추가 그 속에 파묻힌다.
 * 등 쪽 겉면이 접히지 않을 만큼만 선을 편다.
 * @param points 선이 지나는 점 [z, y], back = 등 가운데의 살 [z, y]
 */
export function gentle(points, back) {
  const spots = points.map((p) => [...p]);
  for (let pass = 0; pass < PASSES; pass++) {
    const bend = sharpest(curve(spots), back);
    if (bend.by <= BEND) break;
    const away = spots.map(([z, y]) => Math.hypot(z - bend.z, y - bend.y)).slice(1, -1),
      i = away.indexOf(Math.min(...away)) + 1,
      [a, p, b] = [spots[i - 1], spots[i], spots[i + 1]],
      chord = mix(a[1], b[1], (p[0] - a[0]) / (b[0] - a[0]));
    p[1] = mix(p[1], chord, 0.1);
  }
  return spots;
}

/** 등 쪽으로 가장 많이 굽은 자리 { by: 굽은 정도 × 살까지의 거리, z, y } */
function sharpest({ line, total }, back) {
  const reach = Math.round((NEAR * STEPS) / total),
    turn = (i) => Math.atan2(line[i * 4 + 3], line[i * 4 + 2]);
  let worst = { by: 0 };
  for (let i = reach; i <= STEPS - reach; i++) {
    const [z, y, tz, ty] = line.slice(i * 4, i * 4 + 4),
      curl = (turn(i + reach) - turn(i - reach)) / ((2 * reach * total) / STEPS);
    let high = 0;
    for (const [bz, by] of back)
      if (Math.abs((bz - z) * tz + (by - y) * ty) < NEAR)
        high = Math.max(high, (by - y) * tz - (bz - z) * ty);
    if (curl * high > worst.by) worst = { by: curl * high, z, y };
  }
  return worst;
}

/** 점들을 지나는 매끈한 선(자연 3차 곡선)을 같은 간격으로 나눈다. line = [z, y, 방향 z, 방향 y]의 나열 */
export function curve(points) {
  const n = points.length,
    t = [0];
  for (let i = 1; i < n; i++)
    t.push(t[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const solve = (k) => {
    const a = [],
      c = [],
      d = [],
      m = Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const h0 = t[i] - t[i - 1],
        h1 = t[i + 1] - t[i],
        b = 2 * (h0 + h1) - (i > 1 ? h0 * c[i - 1] : 0);
      c[i] = h1 / b;
      d[i] =
        (6 * ((points[i + 1][k] - points[i][k]) / h1 - (points[i][k] - points[i - 1][k]) / h0) -
          (i > 1 ? h0 * d[i - 1] : 0)) /
        b;
      a[i] = b;
    }
    for (let i = n - 2; i > 0; i--) m[i] = d[i] - (i < n - 2 ? c[i] * m[i + 1] : 0);
    return m;
  };
  const mz = solve(0),
    my = solve(1),
    at = (u, k, m) => {
      let i = 1;
      while (i < n - 1 && t[i] < u) i++;
      const h = t[i] - t[i - 1],
        a = (t[i] - u) / h,
        b = 1 - a;
      return (
        a * points[i - 1][k] +
        b * points[i][k] +
        (((a ** 3 - a) * m[i - 1] + (b ** 3 - b) * m[i]) * h * h) / 6
      );
    };
  const raw = Array.from({ length: STEPS + 1 }, (_, i) => {
      const u = (t[n - 1] * i) / STEPS;
      return [at(u, 0, mz), at(u, 1, my)];
    }),
    s = [0];
  for (let i = 1; i <= STEPS; i++)
    s.push(s[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = s[STEPS],
    line = new Float64Array((STEPS + 1) * 4);
  let q = 1;
  for (let i = 0; i <= STEPS; i++) {
    const want = (total * i) / STEPS;
    while (q < STEPS && s[q] < want) q++;
    const b = clamp((want - s[q - 1]) / (s[q] - s[q - 1]), 0, 1);
    line[i * 4] = mix(raw[q - 1][0], raw[q][0], b);
    line[i * 4 + 1] = mix(raw[q - 1][1], raw[q][1], b);
  }
  for (let i = 0; i <= STEPS; i++) {
    const a = Math.max(0, i - 1) * 4,
      b = Math.min(STEPS, i + 1) * 4,
      z = line[b] - line[a],
      y = line[b + 1] - line[a + 1],
      l = Math.hypot(z, y);
    line[i * 4 + 2] = z / l;
    line[i * 4 + 3] = y / l;
  }
  return { line, total };
}
