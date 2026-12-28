// 판초를 몸 위에 늘어뜨린다. 천을 점으로 보고, 점 사이의 거리를 옷본의 거리로 되돌리는 일을 되풀이한다.
import { AROUND, BACK, dist, ROWS } from "./poncho-cut.js";

export const FPS = 60;
export const SQUASH = 0.36; // 천 무게에 눌리고 남는 털 높이. 서 있던 높이의 몇 배
const STEPS = 230;
const REST = 10; // 몇 걸음마다 쉬는지
const FREE_STEPS = 145; // 이때까지는 등 쪽 천을 뒤로 당겨 편다. 그 뒤로는 털에 걸려 멈춘다

/**
 * 몸이나 앞다리 속으로 들어간 점을 눌린 털 위로 밀어내는 함수를 만든다.
 * q[o], q[o + 1], q[o + 2]가 점 하나이고 lift는 눌린 털에서 더 띄울 거리(m)다.
 */
export function pushOut(body) {
  const legs = body.legs.map((leg) => ({
      x: Math.abs(body.at([0.045, 0.1, 0.08])[0]) * leg.side,
      z: leg.z,
      r: leg.half + leg.loft * SQUASH + 0.002,
    })),
    legTop = body.at([0, 0.165, 0])[1];
  return (q, o, lift) => {
    let hit = false;
    const [s, c, r] = body.polar(q[o], q[o + 1], q[o + 2]);
    if (s > 0.004) {
      const want = body.read(body.R, s, c) + body.lay(s, c, SQUASH) + lift;
      if (r < want) {
        const p = body.place(s, c, want);
        q[o] = p[0];
        q[o + 1] = p[1];
        q[o + 2] = p[2];
        hit = true;
      }
    }
    if (q[o + 1] < legTop)
      for (const leg of legs) {
        const dx = q[o] - leg.x,
          dz = q[o + 2] - leg.z,
          d = Math.hypot(dx, dz) || 1e-6;
        if (d < leg.r) {
          q[o] = leg.x + (dx / d) * leg.r;
          q[o + 2] = leg.z + (dz / d) * leg.r;
          hit = true;
        }
      }
    return hit;
  };
}

/**
 * @param cut cutPoncho의 결과
 * @param seam 목솔기: points(점마다의 자리), angles(목 둘레의 각도), center와 tilt(목솔기 평면의 가운데와 방향)
 * @param lift 천이 눌린 털에서 떠 있는 높이(m)
 * 오래 걸려서 중간중간 쉰다(turns.js).
 * @returns 점마다 x, y, z
 */
export function* drape(body, cut, seam, lift, collide) {
  const { back, front, rest } = cut,
    { points: IN, angles, center, tilt } = seam;
  // 1. 처음 자리: 옷본의 줄을 몸 위에 곧게 펴서 눕힌다
  const N = ROWS * AROUND,
    X = new Float32Array(N * 3),
    P = new Float32Array(N * 3),
    V = new Float32Array(N * 3);
  const mirror = (j) => (BACK - j + AROUND) % AROUND;
  {
    let row = IN.map((p) => p.slice());
    const put = (i) => row.forEach((p, j) => X.set(p, (i * AROUND + j) * 3));
    put(0);
    for (let i = 1; i < ROWS; i++) {
      const next = row.map((p, j) => {
        const inFront = j > BACK,
          a = inFront ? front[0][j - BACK] : back[0][j],
          b = inFront ? front[ROWS - 1][j - BACK] : back[ROWS - 1][j],
          len = dist(a, b),
          dx = Math.abs(b[0] - a[0]) / len,
          dy = (b[1] - a[1]) / len,
          [s, c] = body.polar(...p),
          o = body.place(s, c, 0),
          q = body.place(s, c, 1),
          n = q.map((v, k) => v - o[k]),
          flat = (v) => {
            const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2],
              t = v.map((x, k) => x - d * n[k]),
              l = Math.hypot(...t) || 1;
            return t.map((x) => x / l);
          },
          side = Math.sign(Math.abs(p[0]) < 0.002 ? 0 : p[0]);
        let step;
        if (!inFront) {
          const tail = flat([0, 0, -1]),
            round = [
              n[1] * tail[2] - n[2] * tail[1],
              n[2] * tail[0] - n[0] * tail[2],
              n[0] * tail[1] - n[1] * tail[0],
            ],
            down = round[1] > 0 ? -1 : 1;
          step = tail.map((v, k) => v * dy + round[k] * down * dx * Math.abs(side));
        } else {
          const down = flat([0, -1, -0.15]),
            out = flat([side, 0, -0.6]);
          step = down.map((v, k) => v * dy + out[k] * dx);
        }
        const l = Math.hypot(...step) || 1,
          r = p.map((v, k) => v + ((step[k] / l) * len) / (ROWS - 1));
        collide(r, 0, 0);
        return r;
      });
      row = next.map((p, j) => {
        const a = next[(j + 1) % AROUND],
          b = next[(j - 1 + AROUND) % AROUND];
        return p.map((v, k) => v * 0.5 + (a[k] + b[k]) * 0.25);
      });
      const now = row.map((p) => p.slice());
      row = now.map((p, j) => {
        const m = now[mirror(j)];
        return [(p[0] - m[0]) / 2, (p[1] + m[1]) / 2, (p[2] + m[2]) / 2];
      });
      put(i);
    }
  }
  // 2. 천 계산: 점 사이의 거리를 옷본의 거리로 되돌리는 일을 되풀이한다
  const pairs = [];
  for (const [dj, di, k] of [
    [6, 0, 0.5],
    [0, 6, 0.6],
    [3, 0, 0.35],
    [0, 3, 0.5],
    [2, 0, 0.25],
    [0, 2, 0.3],
    [1, 1, 0.5],
    [-1, 1, 0.5],
    [1, 0, 1],
    [0, 1, 1],
  ])
    for (let i = 0; i < ROWS - di; i++)
      for (let j = 0; j < AROUND; j++) {
        const j2 = (j + dj + AROUND) % AROUND,
          a = i * AROUND + j,
          b = (i + di) * AROUND + j2;
        if (i + di === 0) continue;
        pairs.push(
          a * 3,
          b * 3,
          rest(i, j, i + di, j2),
          k,
          i === 0 ? 1 : 0,
          Math.max(Math.abs(dj), di) >= 3 ? 1 : 0,
        );
      }
  const pair = new Float64Array(pairs),
    limit = new Float32Array(N);
  for (let i = 0; i < ROWS; i++)
    for (let j = 0; j < AROUND; j++)
      limit[i * AROUND + j] =
        1.02 * (j < BACK ? dist(back[i][j], back[0][j]) : dist(front[i][j - BACK], front[0][j - BACK]));
  const dt = 1 / FPS;
  for (let step = 0; step < STEPS; step++) {
    const free = step < FREE_STEPS,
      pull = free ? 0.45 : 0.14;
    for (let e = AROUND; e < N; e++) {
      const j = e % AROUND,
        o = e * 3;
      P[o] = X[o];
      P[o + 1] = X[o + 1];
      P[o + 2] = X[o + 2];
      V[o + 1] -= 9.8 * dt * 0.22;
      V[o] += Math.sin(angles[j]) * 0.35 * dt * 9.8 * pull;
      if (j <= BACK) V[o + 2] -= Math.cos(((j / BACK) * 2 - 1) * 1.15) * dt * 9.8 * pull;
      X[o] += V[o] * dt;
      X[o + 1] += V[o + 1] * dt;
      X[o + 2] += V[o + 2] * dt;
    }
    for (let n = 0; n < 6; n++) {
      for (let q = 0; q < pair.length; q += 6) {
        const a = pair[q],
          b = pair[q + 1],
          dx = X[b] - X[a],
          dy = X[b + 1] - X[a + 1],
          dz = X[b + 2] - X[a + 2],
          l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9,
          over = l - pair[q + 2];
        if (pair[q + 5] && over < 0) continue;
        const m = (over / l) * pair[q + 3];
        if (pair[q + 4]) {
          X[b] -= dx * m;
          X[b + 1] -= dy * m;
          X[b + 2] -= dz * m;
        } else {
          const h = m * 0.5;
          X[a] += dx * h;
          X[a + 1] += dy * h;
          X[a + 2] += dz * h;
          X[b] -= dx * h;
          X[b + 1] -= dy * h;
          X[b + 2] -= dz * h;
        }
      }
      for (let e = AROUND; e < N; e++) {
        const o = e * 3,
          p = IN[e % AROUND],
          dx = X[o] - p[0],
          dy = X[o + 1] - p[1],
          dz = X[o + 2] - p[2],
          l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l > limit[e]) {
          const k = limit[e] / l;
          X[o] = p[0] + dx * k;
          X[o + 1] = p[1] + dy * k;
          X[o + 2] = p[2] + dz * k;
        }
      }
    }
    for (let i = 1; i < ROWS; i++)
      for (let j = 0; j <= AROUND; j++) {
        const m = mirror(j % AROUND),
          a = (i * AROUND + (j % AROUND)) * 3,
          b = (i * AROUND + m) * 3;
        if (b < a) continue;
        const x = (X[a] - X[b]) / 2,
          y = (X[a + 1] + X[b + 1]) / 2,
          z = (X[a + 2] + X[b + 2]) / 2;
        X[a] = x;
        X[b] = -x;
        X[a + 1] = X[b + 1] = y;
        X[a + 2] = X[b + 2] = z;
      }
    const grip = free ? 0.05 : 0.6,
      damp = free ? 0.94 : 0.88;
    for (let e = AROUND; e < N; e++) {
      const o = e * 3;
      if (collide(X, o, lift)) for (let k = 0; k < 3; k++) X[o + k] -= (X[o + k] - P[o + k]) * grip;
      const up =
        (X[o] - center[0]) * tilt[0] +
        (X[o + 1] - center[1]) * tilt[1] +
        (X[o + 2] - center[2]) * tilt[2] +
        0.0012 * Math.min((e / AROUND) | 0, 6);
      if (up > 0) for (let k = 0; k < 3; k++) X[o + k] -= up * tilt[k];
      for (let k = 0; k < 3; k++) V[o + k] = ((X[o + k] - P[o + k]) / dt) * damp;
    }
    if (step % REST === REST - 1) yield;
  }
  return X;
}
