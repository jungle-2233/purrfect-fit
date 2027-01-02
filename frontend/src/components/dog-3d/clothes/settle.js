// 헐렁한 옷을 몸 위에 내려앉힌다. 천을 듬성한 점으로 보고, 점 사이의 거리를 옷감의 길이로 되돌리는 일을 되풀이한다.
import { clamp, COLS, length2, mix, smooth } from "./grid.js";

const DOWN = 44; // 목솔기에서 밑단까지의 점 수
const AROUND = COLS / 2;
const STEPS = 70;
const PASSES = 6;
const FALL = 0.0004; // 한 걸음마다 빨라지는 거리(m)
const GRIP = 0.7; // 몸에 닿은 천이 털에 걸려 덜 미끄러지는 정도
const CALM = 0.86;
const LEG_LEVELS = 9;
const LEAST = 0.7; // 밑단의 둘레가 처음 자리의 둘레보다 줄어드는 한계
const REST = 5; // 몇 걸음마다 쉬는지

/** 네 다리를 높이마다 잰 기둥. 천이 다리를 뚫지 않게 한다 */
function legColumns(body) {
  const { skin } = body.dog,
    S = body.scale,
    fur = body.legs[0].loft * 0.5 + 0.004 * S,
    legs = [0, 1, 2, 3].map(() => Array.from({ length: LEG_LEVELS }, () => [1e9, -1e9, 1e9, -1e9]));
  let top = 0;
  for (let i = 0; i < skin.pos.length / 3; i++) {
    const [x, y, z] = [skin.pos[i * 3], skin.pos[i * 3 + 1], skin.pos[i * 3 + 2]];
    if (y > 0.155 || Math.abs(x) < 0.008) continue;
    const box =
        legs[(x > 0 ? 0 : 1) + (z > 0 ? 0 : 2)][Math.min(LEG_LEVELS - 1, ((y / 0.155) * LEG_LEVELS) | 0)],
      [px, py, pz] = [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]];
    top = Math.max(top, py);
    box[0] = Math.min(box[0], px);
    box[1] = Math.max(box[1], px);
    box[2] = Math.min(box[2], pz);
    box[3] = Math.max(box[3], pz);
  }
  /** 점 q[o]가 다리 안이면 밖으로 민다. */
  return (q, o) => {
    const y = q[o + 1];
    if (y >= top) return;
    const level = clamp(((y / top) * LEG_LEVELS) | 0, 0, LEG_LEVELS - 1);
    for (let n = 0; n < legs.length; n++) {
      const box = legs[n][level],
        x0 = box[0],
        x1 = box[1],
        z0 = box[2],
        z1 = box[3];
      if (x0 > x1) continue;
      const rx = (x1 - x0) / 2 + fur,
        rz = (z1 - z0) / 2 + fur,
        dx = (q[o] - (x0 + x1) / 2) / rx,
        dz = (q[o + 2] - (z0 + z1) / 2) / rz,
        d = length2(dx, dz);
      if (d >= 1 || d < 1e-6) continue;
      q[o] += (dx / d - dx) * rx;
      q[o + 2] += (dz / d - dz) * rz;
    }
  };
}

/** 점이 털에 눌린 몸 속이나 꼬리 뒤로 들어가거나 low(m)보다 낮게 내려가지 않게 하는 함수. 몸통에 닿았으면 true를 돌려준다 */
export function keepOut(body, thick, low = 0.01 * body.scale) {
  const S = body.scale,
    legs = legColumns(body),
    names = body.dog.meta.bones,
    tail = body.at(names.find((b) => b.name === "tail0").at);
  const pushed = [0, 0, 0];
  return (q, o, squash, inHole) => {
    let touched = false;
    const spot = body.polar(q[o], q[o + 1], q[o + 2]),
      s = spot[0],
      c = spot[1],
      r = spot[2];
    if (s > 0.003) {
      const want = body.read(body.R, s, c) + body.lay(s, c, squash) + thick;
      if (r < want) {
        const p = body.place(s, c, want, pushed);
        q[o] = p[0];
        q[o + 1] = p[1];
        q[o + 2] = p[2];
        touched = true;
      }
    }
    if (!inHole) legs(q, o);
    // 꼬리: 등 가운데의 천은 꼬리 앞에서 멈추고, 옆의 천만 엉덩이로 내려간다
    if (Math.abs(q[o]) < 0.02 * S && Math.abs(q[o + 1] - tail[1]) < 0.06 * S)
      q[o + 2] = Math.max(q[o + 2], tail[2] + 0.004 * S);
    q[o + 1] = Math.max(q[o + 1], low);
    return touched;
  };
}

/**
 * @param from 옷의 점마다 처음 자리 x, y, z (rows × COLS)
 * @param cut 칸마다 목솔기에서 밑단까지, halves = 줄마다 등 가운데에서 배 가운데까지 재단한 옷감의 길이(m)
 * @param squash 줄마다 털이 눌리고 남는 정도
 * @param hole 점마다 앞다리 구멍까지의 거리. 음수면 구멍 안. 구멍은 다리에 걸려 있어서 천이 처져도 앞뒤로 미끄러지지 않는다
 * 오래 걸려서 중간중간 쉰다(turns.js).
 * @returns 내려앉은 자리
 */
export function* settle({ from, rows, cut, halves, squash, hole, out }) {
  const N = DOWN * AROUND,
    rowOf = (i) => (i * (rows - 1)) / (DOWN - 1),
    cell = (i, j) => Math.round(rowOf(i)) * COLS + j * 2,
    X = new Float64Array(N * 3),
    P = new Float64Array(N * 3),
    V = new Float64Array(N * 3),
    press = new Float32Array(N),
    open = new Uint8Array(N),
    touch = new Uint8Array(N);
  for (let i = 0; i < DOWN; i++)
    for (let j = 0; j < AROUND; j++) {
      const e = cell(i, j),
        n = i * AROUND + j;
      for (let k = 0; k < 3; k++) X[n * 3 + k] = from[e * 3 + k];
      press[n] = squash[(e / COLS) | 0];
      open[n] = hole[e] < 0.004 ? 1 : 0;
    }
  const caught = [0, 1].map((right) =>
      Array.from({ length: N }, (_, n) => n).filter((n) => open[n] && n % AROUND > AROUND / 2 === !!right),
    ),
    start = X.slice(),
    gap = (a, b) => Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]),
    ties = []; // 점 둘, 옷감에서 잰 거리, 줄어들 때 버티는 정도
  for (let i = 1; i < DOWN; i++) {
    let around = 0;
    for (let j = 0; j < AROUND; j++) around += gap(i * AROUND + j, i * AROUND + ((j + 1) % AROUND));
    // 처음 자리의 둘레보다 재단한 둘레가 길면 남는 만큼 주름이 되고, 짧으면 밑단 쪽에서 둘레가 오므라들어 배 쪽 천이 들린다
    const ratio = (halves[Math.round(rowOf(i))] * 2) / around,
      more = ratio > 1 ? ratio : mix(1, Math.max(LEAST, ratio), smooth(0.45, 0.85, i / (DOWN - 1)));
    for (let j = 0; j < AROUND; j++) {
      const n = i * AROUND + j,
        right = i * AROUND + ((j + 1) % AROUND),
        far = i * AROUND + ((j + 3) % AROUND),
        tall = cut[j * 2] / (DOWN - 1);
      ties.push(n, right, gap(n, right) * more, 0.35, n - AROUND, n, tall, 0.35);
      ties.push(n, far, gap(n, far) * more, 0.05);
      const slant = Math.hypot(tall, gap(n, right));
      ties.push(n - AROUND, right, slant, 0.04, right - AROUND, n, slant, 0.04);
      if (i > 2) ties.push(n - AROUND * 3, n, tall * 3, 0.08);
    }
  }
  const count = ties.length / 4,
    ends = Int32Array.from({ length: count * 2 }, (_, q) => ties[(q >> 1) * 4 + (q & 1)] * 3), // 이은 두 점의 자리
    long = Float64Array.from({ length: count }, (_, q) => ties[q * 4 + 2]),
    firm = Float64Array.from({ length: count }, (_, q) => ties[q * 4 + 3]);
  for (let step = 0; step < STEPS; step++) {
    P.set(X);
    for (let o = AROUND * 3; o < X.length; o += 3) {
      V[o + 1] -= FALL;
      for (let k = 0; k < 3; k++) X[o + k] += V[o + k];
    }
    for (let pass = 0; pass < PASSES; pass++) {
      for (let q = 0; q < count; q++) {
        const a = ends[q * 2],
          b = ends[q * 2 + 1],
          dx = X[b] - X[a],
          dy = X[b + 1] - X[a + 1],
          dz = X[b + 2] - X[a + 2],
          l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9,
          over = l - long[q],
          m = (over / l) * (over > 0 ? 0.9 : firm[q]),
          held = a < AROUND * 3, // 목솔기는 그 자리에 있다
          ma = held ? 0 : m / 2,
          mb = held ? m : m / 2;
        X[a] += dx * ma;
        X[a + 1] += dy * ma;
        X[a + 2] += dz * ma;
        X[b] -= dx * mb;
        X[b + 1] -= dy * mb;
        X[b + 2] -= dz * mb;
      }
      for (const ring of caught) {
        let slid = 0;
        for (const n of ring) slid += (X[n * 3 + 2] - start[n * 3 + 2]) / ring.length;
        for (const n of ring) X[n * 3 + 2] -= slid;
      }
      for (let n = AROUND; n < N; n++) touch[n] = out(X, n * 3, press[n], open[n]) ? 1 : 0;
    }
    for (let o = AROUND * 3; o < X.length; o++) if (touch[(o / 3) | 0]) X[o] -= (X[o] - P[o]) * GRIP;
    // 왼쪽과 오른쪽을 같게 하고, 다음 걸음의 빠르기를 정한다
    for (let i = 1; i < DOWN; i++)
      for (let j = 0; j <= AROUND / 2; j++) {
        const a = (i * AROUND + j) * 3,
          b = (i * AROUND + ((AROUND - j) % AROUND)) * 3,
          x = (X[a] - X[b]) / 2,
          y = (X[a + 1] + X[b + 1]) / 2,
          z = (X[a + 2] + X[b + 2]) / 2;
        X[a] = x;
        X[b] = -x;
        X[a + 1] = X[b + 1] = y;
        X[a + 2] = X[b + 2] = z;
      }
    for (let o = 0; o < X.length; o++) V[o] = (X[o] - P[o]) * CALM;
    if (step % REST === REST - 1) yield;
  }
  // 움직인 만큼을 촘촘한 점으로 옮긴다
  const to = from.slice();
  for (let e = COLS; e < rows * COLS; e++) {
    const u = (((e / COLS) | 0) / (rows - 1)) * (DOWN - 1),
      i = Math.min(DOWN - 2, u | 0),
      j = (e % COLS) >> 1,
      b = (e % 2) / 2,
      j1 = (j + 1) % AROUND;
    for (let k = 0; k < 3; k++) {
      const moved = (r, q) => X[(r * AROUND + q) * 3 + k] - start[(r * AROUND + q) * 3 + k];
      to[e * 3 + k] += mix(
        mix(moved(i, j), moved(i, j1), b),
        mix(moved(i + 1, j), moved(i + 1, j1), b),
        u - i,
      );
    }
  }
  return to;
}
