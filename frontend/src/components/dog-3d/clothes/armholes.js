// 몸통 옷의 앞다리 구멍: 다리 굵기에 털과 여유를 더한 타원
import { COLS } from "./grid.js";

const HALF = COLS / 2;

/**
 * @param rows 옷의 앞뒤 방향 줄 수
 * @param at (줄, 칸, 띄울 거리, 담을 곳) => 옷이 놓인 몸의 자리
 * @returns hole: 점마다 구멍 가장자리까지의 거리(음수면 구멍 안), holes: 구멍 두 개의 크기와 자리, away: 배 가운데에서 옆으로 잰 거리,
 *   angle: 가까운 쪽 구멍의 가운데에서 본 방향(라디안)
 * @param grow 옷이 몸통보다 몇 배 큰지. 큰 옷은 구멍도 그만큼 크다
 */
export function armholes(body, rows, at, grow = 1) {
  const { scale: S } = body,
    N = rows * COLS,
    hole = new Float32Array(N).fill(9),
    angle = new Float32Array(N),
    p = [0, 0, 0],
    p2 = [0, 0, 0],
    away = new Float32Array(N); // away = 배 가운데에서 옆으로 잰 거리
  for (let i = 0; i < rows; i++)
    for (const dir of [1, -1]) {
      let d = 0;
      at(i, 0, 0, p);
      for (let k = 1; k <= HALF; k++) {
        const c = (dir * k + COLS) % COLS;
        at(i, c, 0, p2);
        d += Math.hypot(p2[0] - p[0], p2[1] - p[1], p2[2] - p[2]);
        if (k < HALF || dir > 0) away[i * COLS + c] = d * dir;
        p[0] = p2[0];
        p[1] = p2[1];
        p[2] = p2[2];
      }
    }
  const holes = [],
    armTop = body.at([0.05, 0.199, 0.09])[1],
    inner = 0.0145 * S * body.fit.girth; // 배 가운데에서 다리 안쪽까지
  for (const leg of body.legs) {
    const ra = (leg.half + leg.loft * 0.35 + 0.004 * S) * grow;
    let row = 0,
      best = 9;
    for (let i = 0; i < rows; i++) {
      at(i, (leg.side * 25 + COLS) % COLS, 0, p);
      if (Math.abs(p[2] - leg.z) < best) {
        best = Math.abs(p[2] - leg.z);
        row = i;
      }
    }
    let col = 1;
    for (; col < HALF - 5; col++) {
      at(row, (leg.side * col + COLS) % COLS, 0, p);
      if (p[1] > armTop) break;
    }
    // 헐렁한 옷은 배가 둥글게 처져서, 옆으로 inner만큼 간 자리까지의 천이 더 길다
    let near = 1;
    if (grow > 1)
      while (near < col && Math.abs(at(row, (leg.side * near + COLS) % COLS, 0, p)[0]) < inner) near++;
    const b0 = grow > 1 ? Math.abs(away[row * COLS + ((leg.side * near + COLS) % COLS)]) : inner,
      b1 = Math.abs(away[row * COLS + ((leg.side * col + COLS) % COLS)]),
      mid = (b0 + b1) / 2,
      half = (b1 - b0) / 2;
    holes.push({ leg, ra, mid, half });
    for (let e = 0; e < N; e++) {
      if (away[e] * leg.side < 0) continue;
      at((e / COLS) | 0, e % COLS, 0, p);
      const u = (p[2] - leg.z - 0.002) / ra,
        v = (away[e] * leg.side - mid) / half,
        k = (Math.abs(u) ** 2.4 + Math.abs(v) ** 2.4) ** (1 / 2.4);
      hole[e] = Math.min(hole[e], (k - 1) * ra);
      angle[e] = Math.atan2(v * half, u * ra);
    }
  }
  return { hole, holes, away, angle };
}
