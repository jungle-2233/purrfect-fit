// 앞다리 구멍의 가장자리를 따라가는 선. 테두리(binding.js)와 소매(sleeve.js)가 같은 선을 써서 솔기가 어긋나지 않는다.
import { clamp, COLS, mix } from "./grid.js";
import { unit } from "./surface.js";

export const AROUND = 72; // 구멍을 도는 칸 수
const GAP = 0.45; // 이보다 넓은 각도(라디안)에 천이 없으면 놓을 자리가 없는 것으로 본다
const STRAY = 0.0008; // 잔굴곡을 펼 때 점이 옮겨지는 가장 먼 거리(m)
const SOFT = [
  [1, 1.6],
  [2, 0.9],
  [3, 0.3],
]; // 이웃한 점과 고르게 하는 무게

/** 구멍의 가장자리에서 옷감 쪽으로 far만큼 떨어진 선을 같은 간격의 각도로 AROUND개 나눈 점. 그만한 천이 없는 곳은 null. p = 자리, up = 겉을 보는 방향, s·c = 뼈를 읽을 몸의 자리 */
export function outline({ leg, front, back, mid, half }, far, { spot, hole, arms, sAt, body }) {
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
    // 큰 옷이 접힌 곳에서는 선도 같이 꺾여야 솔기가 벌어지지 않는다. 그래서 STRAY보다 멀리 옮기지 않는다
    const flat = sum.map((v) => v / all),
      share = Math.min(1, STRAY / (Math.hypot(...[0, 1, 2].map((n) => flat[n] - row[n])) || 1));
    const [x, y, z, ux, uy, uz, s0, c0] = flat.map((v, n) => mix(row[n], v, share)),
      p = [x, y, z],
      up = unit([ux, uy, uz]);
    if (sAt) return { p, up, s: s0, c: c0 };
    const [s, c] = body.polar(...p);
    return { p, up, s: clamp(s, 0, body.total), c: c % COLS };
  });
}
