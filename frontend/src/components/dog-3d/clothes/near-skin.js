// 살의 점을 작은 칸에 나눠 담아, 어떤 자리에서 가장 가까운 살을 빨리 찾는다. 옷이 살 속으로 들어가지 않게 밀어낼 때 쓴다.
import { clamp } from "./grid.js";

const CELL = 0.012; // 칸의 크기(m). 이보다 먼 살은 못 찾을 수 있다

/**
 * @param pos 점마다 x, y, z(m), nor = 점마다 겉을 보는 방향(길이 1)
 * @param list 담을 점의 번호, cell 칸의 크기(m). 두꺼운 허벅지처럼 옷감이 살 속 깊이 들어갈 수 있는 데서는 크게 준다
 * @returns find(x, y, z) => 가장 가까운 점의 번호(없으면 -1). off = 그 점의 겉에서 떨어진 거리(m, 살 속이면 음수). lift(점, x, y, z) => 이미 찾은 점의 겉에서 떨어진 거리
 */
export function makeNearSkin(pos, nor, list, cell = CELL) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (const v of list)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[v * 3 + k]);
      hi[k] = Math.max(hi[k], pos[v * 3 + k]);
    }
  const size = hi.map((v, k) => Math.floor((v - lo[k]) / cell) + 1),
    cellOf = (v) => {
      const [i, j, k] = [0, 1, 2].map((a) => ((pos[v * 3 + a] - lo[a]) / cell) | 0);
      return (i * size[1] + j) * size[2] + k;
    },
    first = new Uint32Array(size[0] * size[1] * size[2] + 1),
    cells = Uint32Array.from(list, cellOf);
  for (const e of cells) first[e + 1]++;
  for (let e = 1; e < first.length; e++) first[e] += first[e - 1];
  const put = first.slice(),
    sorted = new Uint32Array(list.length);
  list.forEach((v, n) => (sorted[put[cells[n]]++] = v));

  const near = { off: 0, find, lift };
  function lift(v, x, y, z) {
    const o = v * 3;
    return (x - pos[o]) * nor[o] + (y - pos[o + 1]) * nor[o + 1] + (z - pos[o + 2]) * nor[o + 2];
  }
  function find(x, y, z) {
    const [ci, cj, ck] = [(x - lo[0]) / cell, (y - lo[1]) / cell, (z - lo[2]) / cell].map(Math.floor);
    let best = 1e9,
      found = -1;
    for (let i = Math.max(0, ci - 1); i <= Math.min(size[0] - 1, ci + 1); i++)
      for (let j = Math.max(0, cj - 1); j <= Math.min(size[1] - 1, cj + 1); j++) {
        const row = (i * size[1] + j) * size[2],
          from = first[row + clamp(ck - 1, 0, size[2])],
          to = first[row + clamp(ck + 2, 0, size[2])];
        for (let n = from; n < to; n++) {
          const o = sorted[n] * 3,
            d = (pos[o] - x) ** 2 + (pos[o + 1] - y) ** 2 + (pos[o + 2] - z) ** 2;
          if (d < best) {
            best = d;
            found = sorted[n];
          }
        }
      }
    if (found >= 0) near.off = lift(found, x, y, z);
    return found;
  }
  return near;
}

/** 강아지 파일의 살 방향(정수)을 길이 1로 바꾼다 */
export function skinNormals({ pos, nor }) {
  const out = new Float32Array(pos.length);
  for (let v = 0; v < pos.length / 3; v++) {
    const [x, y, z] = [nor[v * 4], nor[v * 4 + 1], nor[v * 4 + 2]],
      l = Math.hypot(x, y, z) || 1;
    out.set([x / l, y / l, z / l], v * 3);
  }
  return out;
}
