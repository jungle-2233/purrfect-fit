// 살의 점을 작은 칸에 나눠 담아, 어떤 자리에서 가장 가까운 살을 빨리 찾는다. 옷이 살 속으로 들어가지 않게 밀어낼 때 쓴다.
import { clamp, length3 } from "./grid.js";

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
    at = (v, a) => ((pos[v * 3 + a] - lo[a]) / cell) | 0,
    cellOf = (v) => (at(v, 0) * size[1] + at(v, 1)) * size[2] + at(v, 2),
    first = new Uint32Array(size[0] * size[1] * size[2] + 1),
    cells = Uint32Array.from(list, cellOf);
  for (const e of cells) first[e + 1]++;
  for (let e = 1; e < first.length; e++) first[e] += first[e - 1];
  const put = first.slice(),
    sorted = new Uint32Array(list.length);
  list.forEach((v, n) => (sorted[put[cells[n]]++] = v));
  const [x0, y0, z0] = lo,
    [nx, ny, nz] = size,
    spots = new Float32Array(sorted.length * 3); // 칸 차례로 다시 늘어놓은 점의 자리. 이어진 메모리라 빨리 훑는다
  sorted.forEach((v, n) => {
    for (let k = 0; k < 3; k++) spots[n * 3 + k] = pos[v * 3 + k];
  });

  const near = { off: 0, find, lift };
  function lift(v, x, y, z) {
    const o = v * 3;
    return (x - pos[o]) * nor[o] + (y - pos[o + 1]) * nor[o + 1] + (z - pos[o + 2]) * nor[o + 2];
  }
  function find(x, y, z) {
    const ci = Math.floor((x - x0) / cell),
      cj = Math.floor((y - y0) / cell),
      ck = Math.floor((z - z0) / cell),
      i1 = Math.min(nx - 1, ci + 1),
      j1 = Math.min(ny - 1, cj + 1),
      k0 = clamp(ck - 1, 0, nz),
      k1 = clamp(ck + 2, 0, nz);
    let best = 1e9,
      found = -1;
    for (let i = Math.max(0, ci - 1); i <= i1; i++)
      for (let j = Math.max(0, cj - 1); j <= j1; j++) {
        const row = (i * ny + j) * nz,
          to = first[row + k1];
        for (let n = first[row + k0]; n < to; n++) {
          const dx = spots[n * 3] - x,
            dy = spots[n * 3 + 1] - y,
            dz = spots[n * 3 + 2] - z,
            d = dx * dx + dy * dy + dz * dz;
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
    const x = nor[v * 4],
      y = nor[v * 4 + 1],
      z = nor[v * 4 + 2],
      l = length3(x, y, z) || 1;
    out[v * 3] = x / l;
    out[v * 3 + 1] = y / l;
    out[v * 3 + 2] = z / l;
  }
  return out;
}
