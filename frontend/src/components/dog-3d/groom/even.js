// 몸 둘레의 자리마다 값을 모아 이웃과 섞어 둔다. 부위마다 따로 정한 털 길이를 이렇게 섞으면, 부위가 만나는 곳에 경계선이 안 보인다.
const CELL = 0.008; // 칸 하나의 크기(m)
const TIMES = 5; // 이웃한 칸과 섞는 횟수. 다섯 번이면 15mm쯤 번진다

/** @param at 털마다의 자리 [x, y, z, ...] */
export function makeEven(at) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i += 3) for (let k = 0; k < 3; k++) { const v = at[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const [nx, ny, nz] = lo.map((v, k) => Math.ceil((hi[k] - v) / CELL) + 3), row = nx, layer = nx * ny, size = layer * nz;
  let sum = new Float32Array(size), count = new Float32Array(size), spare = new Float32Array(size);
  const near = (v, k) => (v - lo[k]) / CELL + 1;

  /** 한 방향으로 이웃한 두 칸과 더한다. 가장자리 칸은 늘 비어 있다 */
  function spread(list, step) {
    spare.fill(0);
    for (let i = step; i < size - step; i++) spare[i] = list[i - step] + list[i] + list[i + step];
    const done = spare;
    spare = list;
    return done;
  }
  return {
    clear() { sum.fill(0); count.fill(0); },
    add(x, y, z, value) {
      const i = Math.round(near(z, 2)) * layer + Math.round(near(y, 1)) * row + Math.round(near(x, 0));
      sum[i] += value;
      count[i]++;
    },
    blend() {
      for (let t = 0; t < TIMES; t++) for (const step of [1, row, layer]) { sum = spread(sum, step); count = spread(count, step); }
    },
    /** @returns 둘레의 평균. 둘레에 모은 값이 없으면 other */
    read(x, y, z, other) {
      const u = near(x, 0), v = near(y, 1), w = near(z, 2), i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = u - i, b = v - j, c = w - k, o = k * layer + j * row + i;
      const at8 = (list) => ((list[o] * (1 - a) + list[o + 1] * a) * (1 - b) + (list[o + row] * (1 - a) + list[o + row + 1] * a) * b) * (1 - c) + ((list[o + layer] * (1 - a) + list[o + layer + 1] * a) * (1 - b) + (list[o + layer + row] * (1 - a) + list[o + layer + row + 1] * a) * b) * c;
      const n = at8(count);
      return n > 1e-3 ? at8(sum) / n : other;
    },
  };
}
