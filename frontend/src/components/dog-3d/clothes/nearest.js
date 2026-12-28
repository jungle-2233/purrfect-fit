// 점들을 작은 칸에 나눠 담아, 어떤 자리에서 가까운 점 몇 개를 빨리 찾는다.
const CELL = 0.012; // 칸의 크기(m)
const FAR = 12; // 칸을 이만큼까지 넓혀 가며 찾는다

/**
 * @param pos 점마다 x, y, z(m), list = 담을 점의 번호
 * @returns ([x, y, z], 개수) => 가까운 점들의 [거리의 제곱, 번호]. 가까운 것부터
 */
export function nearest(pos, list) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (const v of list)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[v * 3 + k]);
      hi[k] = Math.max(hi[k], pos[v * 3 + k]);
    }
  const size = hi.map((v, k) => Math.max(1, Math.floor((v - lo[k]) / CELL) + 1)),
    cellOf = (v, k) => Math.floor((v - lo[k]) / CELL);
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
  return ([x, y, z], count) => {
    const found = [],
      at = [cellOf(x, 0), cellOf(y, 1), cellOf(z, 2)],
      from = (k, reach) => Math.max(0, at[k] - reach),
      to = (k, reach) => Math.min(size[k] - 1, at[k] + reach);
    // 가운데 칸부터 겹겹이 넓힌다. 이미 찾은 것보다 가까운 점이 더 있을 수 없으면 멈춘다
    for (let reach = 0; reach < FAR; reach++) {
      for (let i = from(0, reach); i <= to(0, reach); i++)
        for (let j = from(1, reach); j <= to(1, reach); j++) {
          const rim = Math.abs(i - at[0]) === reach || Math.abs(j - at[1]) === reach;
          for (let k = from(2, reach); k <= to(2, reach); k++) {
            if (!rim && Math.abs(k - at[2]) !== reach) continue; // 앞에서 본 칸
            const e = (i * size[1] + j) * size[2] + k;
            for (let q = first[e]; q < first[e + 1]; q++) {
              const v = sorted[q],
                d = (pos[v * 3] - x) ** 2 + (pos[v * 3 + 1] - y) ** 2 + (pos[v * 3 + 2] - z) ** 2;
              if (found.length === count && d >= found[count - 1][0]) continue;
              let n = found.length;
              while (n && found[n - 1][0] > d) n--;
              found.splice(n, 0, [d, v]);
              if (found.length > count) found.pop();
            }
          }
        }
      if (found.length === count && found[count - 1][0] <= (reach * CELL) ** 2) break;
    }
    return found.length ? found : list.slice(0, count).map((v) => [1, v]);
  };
}
