// 앞다리 구멍의 가장자리를 따라가는 선. 테두리(binding.js)와 소매(sleeve.js)가 같은 선을 써서 솔기가 어긋나지 않는다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { unit } from "./surface.js";

export const AROUND = 72; // 구멍을 도는 칸 수
const GAP = 0.45; // 이보다 넓은 각도(라디안)에 천이 없으면 놓을 자리가 없는 것으로 본다
const STRAY = 0.0008; // 잔굴곡을 펼 때 점이 옮겨지는 가장 먼 거리(m)
const SOFT = [
  [1, 1.6],
  [2, 0.9],
  [3, 0.3],
]; // 이웃한 점과 고르게 하는 무게
const BACK = [0.1, 0.4]; // 가장자리를 따라갈 때 각도가 이만큼(라디안) 거꾸로 가면 접힌 것으로 본다
const WIDE = [0.013, 0.018]; // 이웃한 점이 이만큼(m) 벌어지는 구멍도 마찬가지다
const EVEN = 0.4; // 그런 가장자리의 점을 각도 대신 길이로 나누는 몫

/** 구멍의 가장자리에서 옷감 쪽으로 far만큼 떨어진 선을 같은 간격의 각도로 AROUND개 나눈 점. 그만한 천이 없는 곳은 null. p = 자리, up = 겉을 보는 방향, s·c = 뼈를 읽을 몸의 자리 */
export function outline({ leg, front, back, mid, half }, far, { spot, hole, arms, sAt, body }) {
  const { away, along } = arms,
    found = [],
    cells = new Map(), // 옷감의 네모칸마다 지나가는 점
    mine = (e) => away[e] * leg.side > 0;
  const meet = (e, f, ...touching) => {
    if (hole[e] > far === hole[f] > far || !mine(e) || !mine(f)) return;
    const t = (hole[e] - far) / (hole[e] - hole[f]),
      [p, q] = [spot(e), spot(f)],
      [pu, qu] = [spot(e, 0.004), spot(f, 0.004)],
      y = mix(along[e], along[f], t),
      x = mix(away[e], away[f], t) * leg.side - mid;
    for (const cell of touching) {
      if (!cells.has(cell)) cells.set(cell, []);
      cells.get(cell).push(found.length);
    }
    found.push({
      angle: Math.atan2(x / half, y / (y > 0 ? front : back)),
      p: p.map((v, a) => mix(v, q[a], t)),
      up: p.map((v, a) => mix(pu[a] - v, qu[a] - q[a], t)),
      s: sAt ? mix(sAt[e], sAt[f], t) : 0,
      c: mix(e % COLS, f % COLS, t),
    });
  };
  for (let e = 0; e < hole.length; e++) {
    if (e % COLS < COLS - 1) meet(e, e + 1, e, e - COLS);
    if (e + COLS < hole.length) meet(e, e + COLS, e, e - 1);
  }
  if (found.length < 8) return Array(AROUND).fill(null);
  const full = 2 * Math.PI;
  untangle(found, cells);
  found.sort((a, b) => a.angle - b.angle);
  const points = [found.at(-1), ...found, found[0]].map(({ angle, p, up, s, c }, k, all) => ({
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

/**
 * 아주 큰 옷은 구멍의 가장자리가 접혀서, 가운데에서 본 각도로 늘어놓으면 접힌 곳의 점들이 뒤섞이고 소매의 솔기가 벌어진다.
 * 그런 구멍에서는 가장자리를 차례로 따라가며, 뒤로 가지 않는 각도를 점마다 다시 매긴다.
 */
function untangle(found, cells) {
  const near = found.map(() => []);
  for (const list of cells.values())
    for (let k = 0; k + 1 < list.length; k += 2) {
      near[list[k]].push(list[k + 1]);
      near[list[k + 1]].push(list[k]);
    }
  const loop = [0];
  for (let was = -1; ;) {
    const here = loop.at(-1),
      next = near[here].find((q) => q !== was);
    if (next === undefined) return; // 끊긴 가장자리는 그대로 둔다
    if (next === 0) break;
    was = here;
    loop.push(next);
  }
  if (loop.length !== found.length) return;
  const n = loop.length,
    full = 2 * Math.PI,
    short = (d) => d - full * Math.round(d / full),
    turns = [0],
    far = [0];
  for (let k = 1; k <= n; k++) {
    const [a, b] = [found[loop[k - 1]], found[loop[k % n]]];
    turns.push(turns[k - 1] + short(b.angle - a.angle));
    far.push(far[k - 1] + Math.hypot(...a.p.map((v, i) => v - b.p[i])));
  }
  const way = Math.sign(turns[n]);
  if (Math.abs(Math.abs(turns[n]) - full) > 0.01) return; // 구멍의 가운데를 돌지 않는다
  // 앞에서부터 가장 큰 각도와 뒤에서부터 가장 작은 각도의 가운데는 뒤로 가지 않는다
  const at = (k) => (turns[((k % n) + n) % n] + turns[n] * Math.floor(k / n)) * way,
    high = [],
    low = [];
  for (let k = -n; k < n * 2; k++) high.push(Math.max(high.at(-1) ?? -Infinity, at(k)));
  for (let k = n * 2 - 1; k >= -n; k--) low.push(Math.min(low.at(-1) ?? Infinity, at(k)));
  low.reverse();
  let back = 0;
  for (let k = 0; k < n; k++) back = Math.max(back, high[k + n] - at(k));
  const steady = Array.from({ length: n * 2 }, (_, k) => (high[k + n] + low[k + n]) / 2),
    length = (k) => far[k % n] + far[n] * Math.floor(k / n);
  let wide = 0; // 각도 한 칸에 드는 가장 긴 가장자리
  for (let k = 0, next = 0; k < n; k++) {
    while (next < n * 2 - 1 && steady[next + 1] - steady[k] < full / AROUND) next++;
    wide = Math.max(wide, length(next) - length(k));
  }
  const share = EVEN * Math.max(smooth(...BACK, back), smooth(...WIDE, wide));
  if (!share) return;
  const first = found[loop[0]].angle,
    shift = loop.reduce((sum, _, k) => sum + steady[k] - (far[k] / far[n]) * full, 0) / n; // 길이로 나눈 각도를 고르게 맞춘다
  loop.forEach((id, k) => {
    const turn = first * way + mix(steady[k], (far[k] / far[n]) * full + shift, share);
    found[id].angle = short(turn * way);
  });
}
