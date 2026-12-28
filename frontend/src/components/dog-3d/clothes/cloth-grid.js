// 옷의 삼각형을 작은 칸에 나눠 담아, 털이나 살에서 뻗은 선이 옷을 어디서 지나는지 빨리 찾는다.
import { clamp } from "./grid.js";

const CELL = 0.008; // 칸 하나의 크기(m)
const INV = 1 / CELL;

/**
 * @param cloth pack.js가 묶은 옷
 * @param toRim 옷의 점마다 열린 가장자리(목, 밑단, 소매 끝, 앞다리 구멍)까지의 거리
 */
export function makeClothGrid(cloth, toRim) {
  const { pos, nor, edge, tint, index } = cloth,
    lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9],
    solid = []; // 털이 지날 수 없는 삼각형. 술과 앞다리 구멍은 뺀다
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (tint[a * 4 + 3] > 0.5 || Math.max(edge[a * 2 + 1], edge[b * 2 + 1], edge[c * 2 + 1]) < 0) continue;
    solid.push(i);
    for (const v of [a, b, c])
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], pos[v * 3 + k]);
        hi[k] = Math.max(hi[k], pos[v * 3 + k]);
      }
  }
  const [nx, ny, nz] = lo.map((v, k) => Math.floor((hi[k] - v) / CELL) + 1),
    cell = (v, k, n) => clamp(Math.floor((v - lo[k]) / CELL), 0, n - 1),
    each = (i, visit) => {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3],
        from = (k, n) => cell(Math.min(pos[a + k], pos[b + k], pos[c + k]), k, n),
        to = (k, n) => cell(Math.max(pos[a + k], pos[b + k], pos[c + k]), k, n);
      for (let x = from(0, nx), x1 = to(0, nx); x <= x1; x++)
        for (let y = from(1, ny), y1 = to(1, ny); y <= y1; y++)
          for (let z = from(2, nz), z1 = to(2, nz); z <= z1; z++) visit((x * ny + y) * nz + z);
    };
  // 칸마다 삼각형 번호를 이어 붙인다. start[칸]부터 start[칸 + 1] 앞까지
  const start = new Uint32Array(nx * ny * nz + 1);
  for (const i of solid) each(i, (e) => start[e + 1]++);
  for (let e = 1; e < start.length; e++) start[e] += start[e - 1];
  const next = start.slice(),
    list = new Uint32Array(start.at(-1));
  for (const i of solid) each(i, (e) => (list[next[e]++] = i));

  /**
   * 점 (ax, ay, az)에서 (bx, by, bz)까지 가다가 처음 만나는 옷을 찾는다.
   * @returns 만난 자리(0~1). 못 만나면 -1
   */
  const seen = new Uint32Array(index.length / 3); // 여러 칸에 걸친 삼각형을 한 선에서 두 번 보지 않는다
  let turn = 0;
  const [lx, ly, lz] = lo;
  const hit = { out: false, rim: 0, vertex: 0 }; // out = 옷 안에서 밖으로 나간다, rim = 만난 자리에서 가장자리까지의 거리
  function cross(ax, ay, az, bx, by, bz) {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / CELL);
    if (steps < 2) return near(ax, ay, az, bx, by, bz);
    // 긴 선은 토막 내어 가까운 쪽부터 본다. 한꺼번에 보면 지나지 않는 칸까지 다 뒤진다
    const [dx, dy, dz] = [(bx - ax) / steps, (by - ay) / steps, (bz - az) / steps];
    for (let k = 0; k < steps; k++) {
      const t = near(
        ax + dx * k,
        ay + dy * k,
        az + dz * k,
        ax + dx * (k + 1),
        ay + dy * (k + 1),
        az + dz * (k + 1),
      );
      if (t >= 0) return (k + t) / steps;
    }
    return -1;
  }
  /** 한 칸보다 짧은 선에서 만나는 옷 */
  function near(ax, ay, az, bx, by, bz) {
    if (
      Math.max(ax, bx) < lo[0] ||
      Math.min(ax, bx) > hi[0] ||
      Math.max(ay, by) < lo[1] ||
      Math.min(ay, by) > hi[1] ||
      Math.max(az, bz) < lo[2] ||
      Math.min(az, bz) > hi[2]
    )
      return -1;
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az,
      x0 = Math.max(0, ((Math.min(ax, bx) - lx) * INV) | 0),
      x1 = Math.min(nx - 1, ((Math.max(ax, bx) - lx) * INV) | 0),
      y0 = Math.max(0, ((Math.min(ay, by) - ly) * INV) | 0),
      y1 = Math.min(ny - 1, ((Math.max(ay, by) - ly) * INV) | 0),
      z0 = Math.max(0, ((Math.min(az, bz) - lz) * INV) | 0),
      z1 = Math.min(nz - 1, ((Math.max(az, bz) - lz) * INV) | 0);
    turn++;
    let best = 2;
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++) {
          const e = (x * ny + y) * nz + z;
          for (let q = start[e]; q < start[e + 1]; q++) {
            const i = list[q];
            if (seen[i / 3] === turn) continue;
            seen[i / 3] = turn;
            const a = index[i] * 3,
              b = index[i + 1] * 3,
              c = index[i + 2] * 3,
              px = pos[a],
              py = pos[a + 1],
              pz = pos[a + 2],
              ux = pos[b] - px,
              uy = pos[b + 1] - py,
              uz = pos[b + 2] - pz,
              vx = pos[c] - px,
              vy = pos[c + 1] - py,
              vz = pos[c + 2] - pz,
              hx = dy * vz - dz * vy,
              hy = dz * vx - dx * vz,
              hz = dx * vy - dy * vx,
              det = ux * hx + uy * hy + uz * hz;
            if (det > -1e-15 && det < 1e-15) continue;
            const f = 1 / det,
              sx = ax - px,
              sy = ay - py,
              sz = az - pz,
              u = f * (sx * hx + sy * hy + sz * hz);
            if (u < 0 || u > 1) continue;
            const qx = sy * uz - sz * uy,
              qy = sz * ux - sx * uz,
              qz = sx * uy - sy * ux,
              v = f * (dx * qx + dy * qy + dz * qz);
            if (v < 0 || u + v > 1) continue;
            const t = f * (vx * qx + vy * qy + vz * qz);
            if (t < 0 || t > 1 || t >= best) continue;
            const [i0, i1, i2] = [index[i], index[i + 1], index[i + 2]];
            if (edge[i0 * 2 + 1] * (1 - u - v) + edge[i1 * 2 + 1] * u + edge[i2 * 2 + 1] * v < 0) continue;
            best = t;
            hit.out = dx * nor[a] + dy * nor[a + 1] + dz * nor[a + 2] > 0;
            hit.rim = toRim[i0];
            hit.vertex = i0;
          }
        }
    return best < 2 ? best : -1;
  }
  return { cross, hit, nor, lo, hi };
}

/** 옷의 점마다 가장 가까운 가장자리까지의 거리. rims = 옷이 열린 가장자리의 점들 */
export function rimsOf({ pos }, rims) {
  return Float32Array.from({ length: pos.length / 3 }, (_, v) =>
    rimDistance(rims, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]),
  );
}

/** 점에서 가장 가까운 가장자리까지의 거리(m) */
export function rimDistance(rims, x, y, z) {
  let best = 1;
  for (let i = 0; i < rims.length; i += 3) {
    const d = (rims[i] - x) ** 2 + (rims[i + 1] - y) ** 2 + (rims[i + 2] - z) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
