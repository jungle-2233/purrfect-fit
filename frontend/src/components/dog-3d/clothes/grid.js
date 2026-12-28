// 옷 계산에 두루 쓰는 작은 함수와, 가로로 이어지는 격자(관을 펼친 것) 다루기
export const COLS = 160; // 둘레 방향 칸 수. 0 = 배, COLS / 2 = 등

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** 고르게 늘어놓은 값들 사이의 값. t = 0이면 첫 값, 1이면 마지막 값 */
export const lerpList = (list, t) => {
  const u = clamp(t, 0, 1) * (list.length - 1),
    i = Math.min(list.length - 2, u | 0);
  return mix(list[i], list[i + 1], u - i);
};

/** 가로는 이어지고(관) 세로는 끝에서 멈추는 격자를 부드럽게 한다. sr·sc = 세로·가로로 번지는 정도(칸) */
export function blur(grid, rows, cols, sr, sc) {
  const down = sr > 0 ? blurRows(grid, rows, cols, kernel(sr)) : grid;
  return sc > 0 ? blurCols(down, rows, cols, kernel(sc)) : Float32Array.from(down);
}

/** 가운데에서 멀어질수록 작아지는 무게. 길이는 홀수이고 합은 1 */
function kernel(spread) {
  const n = Math.max(1, Math.ceil(spread * 2.6));
  const weights = Array.from({ length: n * 2 + 1 }, (_, i) =>
    Math.exp(-((i - n) ** 2) / (2 * spread * spread)),
  );
  const total = weights.reduce((a, b) => a + b);
  return Float64Array.from(weights, (v) => v / total);
}

function blurRows(from, rows, cols, k) {
  const n = k.length >> 1;
  const sum = new Float64Array(cols);
  const out = new Float32Array(from.length);
  for (let i = 0; i < rows; i++) {
    sum.fill(0);
    for (let q = -n; q <= n; q++) {
      const row = clamp(i + q, 0, rows - 1) * cols;
      const w = k[q + n];
      for (let j = 0; j < cols; j++) sum[j] += w * from[row + j];
    }
    out.set(sum, i * cols);
  }
  return out;
}

function blurCols(from, rows, cols, k) {
  const n = k.length >> 1;
  const line = new Float64Array(cols + n * 2); // 양 끝에 반대쪽 값을 이어 붙인 한 줄
  const out = new Float32Array(from.length);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < line.length; j++) line[j] = from[i * cols + ((j - n + cols * 4) % cols)];
    for (let j = 0; j < cols; j++) {
      let v = 0;
      for (let q = 0; q < k.length; q++) v += k[q] * line[j + q];
      out[i * cols + j] = v;
    }
  }
  return out;
}

/**
 * 격자마다 값이 없는 칸을 둘레의 값으로 채운다.
 * @param sums 격자들. 칸마다 값 × 무게의 합
 * @param weight 모든 격자가 함께 쓰는 무게의 합
 */
export function fill(sums, weight, rows, cols) {
  const known = Float32Array.from(weight, (w) => (w > 1e-4 ? 1 : 0));
  const first = known.slice();
  const filled = sums.map((sum) => sum.map((v, i) => (known[i] ? v / weight[i] : 0)));
  const values = filled.map((grid) => grid.slice());
  for (const spread of [1, 2, 4, 8, 16, 30]) {
    if (known.every((v) => v)) break;
    const near = blur(first, rows, cols, spread, spread);
    const fresh = known.map((v, i) => (!v && near[i] > 0.03 ? 1 : 0));
    filled.forEach((grid, g) => {
      const around = blur(values[g], rows, cols, spread, spread);
      for (let i = 0; i < grid.length; i++) if (fresh[i]) grid[i] = around[i] / near[i];
    });
    fresh.forEach((v, i) => {
      if (v) known[i] = 1;
    });
  }
  return filled;
}
