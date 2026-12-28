// 펼친 옷 사진을 3D 옷의 겉면에 놓는다. 자리마다 "펼친 옷에서 목솔기부터 몇 m 아래인가"를 구한다.
// 3D에서 목부터 앞다리까지는 실제 옷본보다 길고 휘어 있어서, 한 줄씩 고르게 펴면 옆구리의 글자가 기울고 배 쪽에서 번진다.
// 그래서 목·밑단·앞다리 구멍의 자리를 사진과 맞추고, 눈에 보이는 데서는 무늬의 크기를 지키며, 모자라거나 남는 길이는 다리 사이처럼 안 보이는 데로 보낸다.
import { clamp, COLS, mix, smooth } from "./grid.js";

const R = 44, // 목솔기 → 밑단
  K = COLS / 4, // 등 가운데 → 배 가운데. 옷 격자의 두 칸마다 하나
  TOP = COLS / 2,
  ROUNDS = 160,
  BIB = 0.09, // 두 앞다리 사이의 가슴이 시작되는 자리. 구멍의 가운데에서 배 쪽으로
  PIN = 6; // 앞다리 구멍의 자리를 붙드는 세기

/**
 * @param cloth { rows 옷 격자의 줄 수, at (줄, 칸) => 3D 자리, hole 칸마다 앞다리 구멍까지의 거리(m), share 칸 => 등 가운데 0 ~ 배 가운데 1 }
 * @param flat 펼친 옷 { hemAt 둘레 방향 자리 => 목솔기에서 밑단까지의 길이(m), sideLen 옆선의 길이(m), leg 옆선에서 앞다리 구멍의 가운데가 오는 자리 0~1 }
 *   free 배판에 등판 옷감을 되풀이해 쓴 옷인지. 이런 옷은 앞 목솔기에 맞출 무늬가 없으므로 가슴에서도 무늬가 제 크기로 이어지게 둔다
 * @returns (줄 0~1, 둘레 방향 자리 0~1) => 사진에서 읽을 줄 0~1
 */
export function unroll({ rows, at, hole, share }, { hemAt, sideLen, leg, free, open }) {
  const W = K + 1,
    N = (R + 1) * W,
    turns = Array.from({ length: W }, (_, k) => share(TOP - k * 2)),
    spots = Array.from({ length: N }, (_, n) => at(rowOf((n / W) | 0), TOP - (n % W) * 2)),
    away = Float32Array.from({ length: N }, (_, n) => hole[rowOf((n / W) | 0) * COLS + ((TOP - (n % W) * 2 + COLS) % COLS)]),
    y = new Float64Array(N),
    held = new Uint8Array(N), // 목과 밑단은 움직이지 않는다
    pull = new Float64Array(N),
    goal = new Float64Array(N);
  function rowOf(i) {
    return Math.round((i * (rows - 1)) / R);
  }
  // 앞다리 구멍의 가운데
  let [n, legRow, legTurn] = [0, 0, 0];
  for (let e = 0; e < N; e++)
    if (away[e] < 0) {
      n++;
      legRow += (e / W) | 0;
      legTurn += turns[e % W];
    }
  const holed = n > 0 && leg !== undefined;
  legRow = n ? legRow / n : R / 2;
  legTurn = n ? legTurn / n : 0.76;
  for (let k = 0; k < W; k++) {
    let far = 0;
    const fars = [0],
      hem = hemAt(turns[k]);
    for (let i = 1; i <= R; i++) fars.push((far += gap(spots[i * W + k], spots[(i - 1) * W + k])));
    const here = lerp(fars, legRow);
    for (let i = 0; i <= R; i++) {
      const e = i * W + k;
      y[e] = (hem * fars[i]) / far;
      held[e] = i === R || (i === 0 && !(free && turns[k] > 0.4)) ? 1 : 0;
      if (holed && away[e] < 0.004 && !held[e] && i >= legRow - 1) {
        pull[e] = open ? PIN / 20 : PIN;
        goal[e] = clamp(leg * sideLen + fars[i] - here, 0.1 * hem, 0.95 * hem);
      } else if (holed && !free && !held[e] && turns[k] > legTurn + BIB && i < legRow) {
        // 앞에서 보이는 가슴. 목솔기부터 제 크기대로 놓고, 배판이 모자라면 다리 사이로 갈수록 천천히 늘인다
        const left = 0.8 * hem;
        pull[e] = PIN;
        goal[e] = left * (1 - Math.exp(-(fars[i] / left) - 0.5 * (fars[i] / left) ** 2));
      }
    }
  }
  // 칸마다의 힘: 무늬가 결 방향으로 제 크기대로 놓이려는 정도
  const cells = [];
  for (let i = 0; i < R; i++)
    for (let k = 0; k < K; k++) {
      const n0 = i * W + k,
        [p, q, r, s] = [spots[n0], spots[n0 + 1], spots[n0 + W], spots[n0 + W + 1]],
        down = [0, 1, 2].map((x) => (r[x] + s[x] - p[x] - q[x]) / 2),
        side = [0, 1, 2].map((x) => (q[x] + s[x] - p[x] - r[x]) / 2),
        E = dot(down, down),
        F = dot(down, side),
        G = dot(side, side),
        w = seen((i + 0.5 - legRow) / R, turns[k], Math.min(away[n0], away[n0 + W + 1])) / Math.sqrt(Math.max(1e-12, E * G - F * F)),
        long = Math.sqrt(E) || 1e-6;
      cells.push([n0, w * G, -w * F, w * E, long, F / long]);
    }
  function seen(row, turn, near) {
    if (near < 0) return open ? 0.6 : 0.03;
    const inner = smooth(legTurn - 0.02, legTurn + 0.08, turn), // 앞다리보다 안쪽
      behind = smooth(-0.12, -0.02, row),
      // 앞다리 바로 앞의 어깨: 여기서 가슴의 무늬와 옆구리의 무늬가 어긋난 만큼을 메운다
      shoulder = smooth(legTurn - 0.2, legTurn - 0.12, turn) * (1 - smooth(legTurn, legTurn + 0.08, turn)) * smooth(-0.24, -0.14, row) * (1 - smooth(-0.03, 0.03, row));
    return mix(mix(mix(0.6, 1, smooth(0, 0.02, near)), open ? 0.6 : 0.06, shoulder), open ? 0.3 : 0.05, inner * behind) * (1 + 2 * inner * (1 - behind));
  }
  const push = (v, out, target) => {
    out.fill(0);
    for (const [n0, a, b, d, long, lean] of cells) {
      const [p, q, r, s] = [v[n0], v[n0 + 1], v[n0 + W], v[n0 + W + 1]],
        ei = (r + s - p - q) / 2 - (target ? long : 0),
        ek = (q + s - p - r) / 2 - (target ? lean : 0),
        fi = (a * ei + b * ek) / 2,
        fk = (b * ei + d * ek) / 2,
        twist = (p - q - r + s) * (a + d) * 0.04;
      out[n0] += -fi - fk + twist;
      out[n0 + 1] += -fi + fk - twist;
      out[n0 + W] += fi - fk - twist;
      out[n0 + W + 1] += fi + fk + twist;
    }
    for (let e = 0; e < N; e++) out[e] = held[e] ? 0 : out[e] + pull[e] * (v[e] - (target ? goal[e] : 0));
  };
  const near = new Float64Array(N);
  for (const [n0, a, , d] of cells) for (const e of [n0, n0 + 1, n0 + W, n0 + W + 1]) near[e] += (a + d) * 0.29;
  for (let e = 0; e < N; e++) near[e] += pull[e];
  // 켤레기울기법
  const g = new Float64Array(N),
    dir = new Float64Array(N),
    bent = new Float64Array(N);
  push(y, g, true);
  let size = 0;
  for (let e = 0; e < N; e++) {
    dir[e] = -g[e] / near[e];
    size += (g[e] * g[e]) / near[e];
  }
  const start = size;
  for (let round = 0; round < ROUNDS && size > start * 1e-8; round++) {
    push(dir, bent, false);
    let curve = 0;
    for (let e = 0; e < N; e++) curve += dir[e] * bent[e];
    if (!(curve > 0)) break;
    const step = size / curve;
    let next = 0;
    for (let e = 0; e < N; e++) {
      y[e] += step * dir[e];
      g[e] += step * bent[e];
      next += (g[e] * g[e]) / near[e];
    }
    for (let e = 0; e < N; e++) dir[e] = -g[e] / near[e] + (next / size) * dir[e];
    size = next;
  }
  return (part, turn) => {
    let k = 0;
    while (k < K - 1 && turns[k + 1] < turn) k++;
    const t = clamp((turn - turns[k]) / Math.max(1e-6, turns[k + 1] - turns[k]), 0, 1),
      u = clamp(part, 0, 1) * R,
      i = Math.min(R - 1, u | 0),
      row = (j) => mix(y[j * W + k], y[j * W + k + 1], t);
    const down = mix(row(i), row(i + 1), u - i) / (turn < 0.5 ? hemAt(turn) : sideLen),
      from = free ? 0.1 * smooth(0.46, 0.54, turn) : 0; // 목솔기에 붙은 줄은 사진에서 눌려 있어 조금 아래부터 되풀이한다
    // 목솔기보다 앞은 무늬를 뒤집어 잇는다
    return Math.min(1, from + Math.abs(down - from));
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (list, u) => mix(list[Math.floor(u)], list[Math.min(list.length - 1, Math.floor(u) + 1)], u % 1);
