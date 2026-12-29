// 점들을 작은 칸에 나눠 담아, 어떤 자리에서 가까운 점 몇 개를 빨리 찾는다.
const CELL = 0.012; // 칸의 크기(m). 점이 촘촘하면 작게 주어야 덜 뒤진다
const FAR = 12; // 칸을 이만큼까지 넓혀 가며 찾는다

/**
 * @param pos 점마다 x, y, z(m), list = 담을 점의 번호, cell = 칸의 크기(m)
 * @returns ([x, y, z], 개수) => 가까운 점들의 [거리의 제곱, 번호]. 가까운 것부터
 */
export function nearest(pos, list, cell = CELL) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (const v of list)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[v * 3 + k]);
      hi[k] = Math.max(hi[k], pos[v * 3 + k]);
    }
  const size = hi.map((v, k) => Math.max(1, Math.floor((v - lo[k]) / cell) + 1)),
    cellOf = (v, k) => Math.floor((v - lo[k]) / cell);
  // 칸마다 점의 번호를 이어 붙인다. first[칸]부터 first[칸 + 1] 앞까지
  const cells = Uint32Array.from(
      list,
      (v) =>
        (cellOf(pos[v * 3], 0) * size[1] + cellOf(pos[v * 3 + 1], 1)) * size[2] + cellOf(pos[v * 3 + 2], 2),
    ),
    first = new Uint32Array(size[0] * size[1] * size[2] + 1);
  for (const e of cells) first[e + 1]++;
  for (let e = 1; e < first.length; e++) first[e] += first[e - 1];
  const put = first.slice(),
    sorted = new Uint32Array(list.length);
  list.forEach((v, n) => (sorted[put[cells[n]]++] = v));
  const spots = new Float64Array(sorted.length * 3); // 칸 차례로 다시 늘어놓은 점의 자리. 이어진 메모리라 빨리 훑는다
  sorted.forEach((v, n) => {
    for (let k = 0; k < 3; k++) spots[n * 3 + k] = pos[v * 3 + k];
  });
  const [nx, ny, nz] = size;
  let far = new Float64Array(8), // 지금까지 찾은 가까운 점들의 거리의 제곱과 번호. 가까운 것부터
    ids = new Uint32Array(8);
  return ([x, y, z], count) => {
    if (far.length < count) [far, ids] = [new Float64Array(count), new Uint32Array(count)];
    const ci = cellOf(x, 0),
      cj = cellOf(y, 1),
      ck = cellOf(z, 2);
    let found = 0;
    const look = (e) => {
      for (let q = first[e], to = first[e + 1]; q < to; q++) {
        const dx = spots[q * 3] - x,
          dy = spots[q * 3 + 1] - y,
          dz = spots[q * 3 + 2] - z,
          d = dx * dx + dy * dy + dz * dz;
        if (found === count && d >= far[count - 1]) continue;
        let n = found < count ? found++ : count - 1;
        for (; n && far[n - 1] > d; n--) {
          far[n] = far[n - 1];
          ids[n] = ids[n - 1];
        }
        far[n] = d;
        ids[n] = sorted[q];
      }
    };
    // 가운데 칸부터 겹겹이 넓힌다. 이미 찾은 것보다 가까운 점이 더 있을 수 없으면 멈춘다
    for (let reach = 0; reach < FAR; reach++) {
      const i1 = Math.min(nx - 1, ci + reach),
        j1 = Math.min(ny - 1, cj + reach),
        [k0, k1] = [ck - reach, ck + reach];
      for (let i = Math.max(0, ci - reach); i <= i1; i++)
        for (let j = Math.max(0, cj - reach); j <= j1; j++) {
          const row = (i * ny + j) * nz;
          if (Math.abs(i - ci) === reach || Math.abs(j - cj) === reach)
            for (let k = Math.max(0, k0); k <= Math.min(nz - 1, k1); k++) look(row + k);
          else {
            // 안쪽 칸은 앞에서 보았다. 앞뒤 끝의 칸만 새 칸이다
            if (k0 >= 0 && k0 < nz) look(row + k0);
            if (k1 >= 0 && k1 < nz) look(row + k1);
          }
        }
      if (found === count && far[count - 1] <= (reach * cell) ** 2) break;
    }
    if (!found) return list.slice(0, count).map((v) => [1, v]);
    return Array.from({ length: found }, (_, n) => [far[n], ids[n]]);
  };
}
