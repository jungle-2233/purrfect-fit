// 몸을 감싼 옷감을 평면에 펼친 옷본. 무늬는 이 옷본 위에서 읽는다.
// 목솔기부터 잰 길이로 무늬를 붙이면 목솔기와 밑단이 나란하지 않은 만큼 무늬가 비스듬히 늘어난다. 진짜 옷은 평평한 천을 잘라 만들어서 그렇지 않다.
import { blur, clamp, COLS, mix } from "./grid.js";

const HALF = COLS / 2; // 등 가운데에서 배 가운데까지의 칸 수
const COARSE = 4; // 옷본을 셈하는 칸의 간격
const PASSES = 90;
const SOFT = 0.25; // 둥근 엉덩이는 평면에 다 펴지지 않는다. 옆으로는 길이를 지키고 아래로는 이만큼만 버텨서 고르게 나눈다
const SMOOTH = 3; // 배판을 등판에 맞춰 내리는 정도를 이만큼의 줄에 걸쳐 고르게 한다
const STRAIGHT = 0.9; // 한 칸 건너 있는 두 점은 이 몫보다 가까워지지 않는다. 엉덩이처럼 둥근 곳에서 옷본이 접히지 않게 한다

/**
 * 등판(등 가운데 ~ 옆솔기)과 배판(옆솔기 ~ 배 가운데)을 따로 펼친다. 왼쪽과 오른쪽은 같으므로 한쪽만 셈한다.
 * @param at (줄, 칸) => 몸에 얹힌 옷감의 자리. grew = 몸에 얹힌 길이의 몇 배로 재단했는지
 * @param wants 줄마다 옷의 둘레(m), seam = 옆솔기의 칸(등 가운데에서 센 수, COARSE의 배수), open = 그 줄의 옆솔기가 앞다리 구멍 안인지
 * @returns (줄, 등 가운데에서 센 칸 수, 배판인지) => [판의 가운데에서 옆으로, 가운데 목솔기에서 아래로](m)
 */
export function flatten({ rows, at, grew, wants, seam, open }) {
  const down = Math.round((rows - 1) / COARSE),
    rowOf = (n) => Math.round((n * (rows - 1)) / down),
    spots = Array.from({ length: down + 1 }, (_, n) =>
      Array.from({ length: HALF / COARSE + 1 }, (_, k) => at(rowOf(n), (HALF + k * COARSE) % COLS)),
    ),
    // 몸에 얹힌 길이를 옷감의 실제 길이로 바꾸는 배수
    across = spots.map((line, n) => wants[rowOf(n)] / 2 / sum(line.slice(1).map((p, k) => far(p, line[k]))));
  /** first칸에서 last칸까지를 펼친다. first가 판의 가운데 */
  const spread = (first, last) => {
    const way = Math.sign(last - first),
      cols = Math.abs(last - first) + 1,
      real = (n, j) => spots[n][first + way * j],
      X = new Float64Array((down + 1) * cols),
      Y = new Float64Array(X.length),
      ties = [], // 점 둘, 그 사이 옷감의 길이, 지키는 정도
      stiff = []; // 한 칸 건너 있는 점 둘과 가장 가까울 수 있는 거리
    const wide = new Float64Array(X.length), // 왼쪽 점, 위쪽 점까지의 옷감 길이
      fall = new Float64Array(X.length);
    for (let n = 0; n <= down; n++)
      for (let j = 0; j < cols; j++) {
        const e = n * cols + j,
          p = real(n, j),
          up = n ? minus(p, real(n - 1, j)).map((v) => v * grew) : [0, 0, 0],
          /** 윗줄에서 j - 1칸과 j칸 사이 */
          side = (j) => minus(real(n - 1, j), real(n - 1, j - 1)).map((v) => v * across[n - 1]);
        fall[e] = Math.hypot(...up);
        if (n) {
          Y[e] = Y[(n - 1) * cols] + fall[n * cols];
          ties.push([e - cols, e, fall[e], SOFT]);
          // 대각선: 옆으로 간 길이와 아래로 간 길이가 이루는 각도를 그대로 둔다
          if (j) ties.push([e - cols - 1, e, Math.hypot(...side(j).map((v, k) => v + up[k])), SOFT]);
          if (j < cols - 1)
            ties.push([e - cols + 1, e, Math.hypot(...side(j + 1).map((v, k) => up[k] - v)), SOFT]);
        }
        if (j) {
          wide[e] = far(p, real(n, j - 1)) * across[n];
          X[e] = X[e - 1] + wide[e];
          ties.push([e - 1, e, wide[e], 1]);
        }
        if (n > 1) stiff.push([e - 2 * cols, e, STRAIGHT * (fall[e] + fall[e - cols]), SOFT]);
        if (j > 1) stiff.push([e - 2, e, STRAIGHT * (wide[e] + wide[e - 1]), 1]);
      }
    const pull = ([a, b, goal, firm], least) => {
      const dx = X[b] - X[a],
        dy = Y[b] - Y[a],
        l = Math.hypot(dx, dy) || 1e-9,
        m = ((l - goal) / l) * 0.5 * firm;
      if (least && m > 0) return;
      // 가운데 줄은 옆으로 움직이지 않는다
      if (a % cols) X[a] += dx * m;
      if (b % cols) X[b] -= dx * m;
      Y[a] += dy * m;
      Y[b] -= dy * m;
    };
    for (let pass = 0; pass < PASSES; pass++) {
      for (let q = 0; q < ties.length; q++) pull(ties[pass % 2 ? ties.length - 1 - q : q]);
      for (const tie of stiff) pull(tie, true);
    }
    const start = Y[0];
    return (i, k) => {
      const u = clamp((i / (rows - 1)) * down, 0, down - 1e-6),
        v = clamp(Math.abs(k / COARSE - first), 0, cols - 1.000001),
        [n, j] = [u | 0, v | 0],
        read = (G) =>
          mix(
            mix(G[n * cols + j], G[n * cols + j + 1], v - j),
            mix(G[(n + 1) * cols + j], G[(n + 1) * cols + j + 1], v - j),
            u - n,
          );
      return [read(X), read(Y) - start];
    };
  };
  const [back, belly] = [spread(0, seam / COARSE), spread(HALF / COARSE, seam / COARSE)],
    shift = matched(rows, open, (i) => back(i, seam)[1] - belly(i, seam)[1]);
  return (i, k, under) => {
    const [x, y] = (under ? belly : back)(i, k);
    return [x, under ? y + shift[i] : y];
  };
}

/**
 * 줄무늬와 누빈 줄이 옆솔기에서 끊기지 않게, 배판의 줄마다 등판과 어긋난 만큼 내린다.
 * 앞다리 구멍에서는 솔기가 없으므로 구멍 위와 아래의 값을 고르게 잇는다.
 */
function matched(rows, open, off) {
  const shift = Float64Array.from({ length: rows }, (_, i) => (open(i) ? NaN : off(i)));
  let last = -1; // 값이 있는 앞줄
  for (let i = 0; i <= rows; i++) {
    if (i < rows && Number.isNaN(shift[i])) continue;
    for (let q = last + 1; q < i; q++)
      shift[q] =
        last < 0 ? shift[i] : i === rows ? shift[last] : mix(shift[last], shift[i], (q - last) / (i - last));
    last = i;
  }
  return blur(shift, rows, 1, SMOOTH, 0);
}

/** 옆솔기의 칸. 앞다리 구멍의 가운데를 지난다 */
export function seamColumn({ holes, away, along }, rows) {
  const { mid, leg } = holes[0];
  let best = 9,
    found = HALF * 0.6;
  for (let i = 0; i < rows; i++)
    for (let k = 1; k < HALF; k++) {
      const e = i * COLS + ((HALF - leg.side * k + COLS) % COLS),
        d = Math.hypot(away[e] * leg.side - mid, along[e]);
      if (d < best) [best, found] = [d, k];
    }
  return clamp(Math.round(found / COARSE), 4, HALF / COARSE - 4) * COARSE;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);
const minus = (a, b) => a.map((v, k) => v - b[k]);
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
