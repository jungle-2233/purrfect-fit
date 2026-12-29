// 옷의 삼각형을 작은 칸에 나눠 담아, 털이나 살에서 뻗은 선이 옷을 어디서 지나는지 빨리 찾는다.
import { clamp, length3 } from "./grid.js";

const CELL = 0.005; // 칸 하나의 크기(m)
const INV = 1 / CELL;
const STEP = 0.008; // 긴 선은 이만큼씩(m) 토막 내어 본다
const APART = 1e-5; // 선의 양 끝이 삼각형의 면에서 같은 쪽으로 이보다(m) 떨어져 있으면 지나지 않는다

/**
 * @param cloth pack.js가 묶은 옷
 * @param toRim 옷의 점마다 열린 가장자리(목, 밑단, 소매 끝, 앞다리 구멍)까지의 거리
 */
export function makeClothGrid(cloth, toRim) {
  const { nor, edge, tint, index } = cloth,
    lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9],
    solid = []; // 털이 지날 수 없는 삼각형. 술과 앞다리 구멍은 뺀다
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    if (tint[a * 4 + 3] > 0.5 || Math.max(edge[a * 2 + 1], edge[b * 2 + 1], edge[c * 2 + 1]) < 0) continue;
    solid.push(i);
  }
  const { spots, planes, rounds } = lay(solid, cloth);
  for (let o = 0; o < spots.length; o++) {
    lo[o % 3] = Math.min(lo[o % 3], spots[o]);
    hi[o % 3] = Math.max(hi[o % 3], spots[o]);
  }
  const [nx, ny, nz] = lo.map((v, k) => Math.floor((hi[k] - v) / CELL) + 1),
    most = [nx - 1, ny - 1, nz - 1],
    boxes = new Uint16Array(solid.length * 6); // 삼각형마다 걸친 칸: x, y, z의 처음과 끝
  for (let n = 0; n < solid.length; n++)
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [spots[n * 9 + k], spots[n * 9 + 3 + k], spots[n * 9 + 6 + k]];
      boxes[n * 6 + k] = clamp(Math.floor((Math.min(a, b, c) - lo[k]) / CELL), 0, most[k]);
      boxes[n * 6 + 3 + k] = clamp(Math.floor((Math.max(a, b, c) - lo[k]) / CELL), 0, most[k]);
    }
  // 칸마다 삼각형 번호를 이어 붙인다. start[칸]부터 start[칸 + 1] 앞까지
  const start = new Uint32Array(nx * ny * nz + 1);
  for (let o = 0; o < boxes.length; o += 6)
    for (let x = boxes[o]; x <= boxes[o + 3]; x++)
      for (let y = boxes[o + 1]; y <= boxes[o + 4]; y++)
        for (let z = boxes[o + 2]; z <= boxes[o + 5]; z++) start[(x * ny + y) * nz + z + 1]++;
  for (let e = 1; e < start.length; e++) start[e] += start[e - 1];
  const next = start.slice(),
    list = new Uint32Array(start.at(-1));
  for (let o = 0; o < boxes.length; o += 6)
    for (let x = boxes[o]; x <= boxes[o + 3]; x++)
      for (let y = boxes[o + 1]; y <= boxes[o + 4]; y++)
        for (let z = boxes[o + 2]; z <= boxes[o + 5]; z++) list[next[(x * ny + y) * nz + z]++] = o / 6;

  /**
   * 점 (ax, ay, az)에서 (bx, by, bz)까지 가다가 처음 만나는 옷을 찾는다.
   * @returns 만난 자리(0~1). 못 만나면 -1
   */
  const seen = new Uint32Array(solid.length); // 여러 칸에 걸친 삼각형을 한 선에서 두 번 보지 않는다
  let turn = 0;
  const [lx, ly, lz] = lo,
    [hx, hy, hz] = hi;
  const hit = { out: false, rim: 0, vertex: 0 }; // out = 옷 안에서 밖으로 나간다, rim = 만난 자리에서 가장자리까지의 거리
  function cross(ax, ay, az, bx, by, bz) {
    const steps = Math.ceil(length3(bx - ax, by - ay, bz - az) / STEP);
    if (steps < 2) return near(ax, ay, az, bx, by, bz);
    // 긴 선은 토막 내어 가까운 쪽부터 본다. 한꺼번에 보면 지나지 않는 칸까지 다 뒤진다
    const dx = (bx - ax) / steps,
      dy = (by - ay) / steps,
      dz = (bz - az) / steps;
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
      Math.max(ax, bx) < lx ||
      Math.min(ax, bx) > hx ||
      Math.max(ay, by) < ly ||
      Math.min(ay, by) > hy ||
      Math.max(az, bz) < lz ||
      Math.min(az, bz) > hz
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
          for (let q = start[e], q1 = start[e + 1]; q < q1; q++) {
            const n = list[q];
            if (seen[n] === turn) continue;
            seen[n] = turn;
            const w = n * 4,
              nx = planes[w],
              ny = planes[w + 1],
              nz = planes[w + 2],
              from = ax * nx + ay * ny + az * nz - planes[w + 3],
              to = bx * nx + by * ny + bz * nz - planes[w + 3];
            if ((from > APART && to > APART) || (from < -APART && to < -APART)) continue;
            // 면을 지나는 점이 삼각형의 가운데에서 멀면 삼각형 밖이다
            const s = from / (from - to),
              gx = ax + dx * s - rounds[w],
              gy = ay + dy * s - rounds[w + 1],
              gz = az + dz * s - rounds[w + 2];
            if (gx * gx + gy * gy + gz * gz > rounds[w + 3]) continue;
            const o = n * 9,
              px = spots[o],
              py = spots[o + 1],
              pz = spots[o + 2],
              ux = spots[o + 3] - px,
              uy = spots[o + 4] - py,
              uz = spots[o + 5] - pz,
              vx = spots[o + 6] - px,
              vy = spots[o + 7] - py,
              vz = spots[o + 8] - pz,
              rx = dy * vz - dz * vy,
              ry = dz * vx - dx * vz,
              rz = dx * vy - dy * vx,
              det = ux * rx + uy * ry + uz * rz;
            if (det > -1e-15 && det < 1e-15) continue;
            const f = 1 / det,
              sx = ax - px,
              sy = ay - py,
              sz = az - pz,
              u = f * (sx * rx + sy * ry + sz * rz);
            if (u < 0 || u > 1) continue;
            const qx = sy * uz - sz * uy,
              qy = sz * ux - sx * uz,
              qz = sx * uy - sy * ux,
              v = f * (dx * qx + dy * qy + dz * qz);
            if (v < 0 || u + v > 1) continue;
            const t = f * (vx * qx + vy * qy + vz * qz);
            if (t < 0 || t > 1 || t >= best) continue;
            const i = solid[n],
              i0 = index[i],
              i1 = index[i + 1],
              i2 = index[i + 2],
              a = i0 * 3;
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

/** 삼각형마다 세 점의 자리(spots), 면의 방향·자리(planes), 세 점을 감싸는 공의 가운데와 반지름의 제곱(rounds)을 이어서 적는다. 넓이가 거의 없는 삼각형은 면을 0으로 두어 거르지 않는다 */
function lay(solid, { pos, index }) {
  const spots = new Float32Array(solid.length * 9),
    planes = new Float64Array(solid.length * 4),
    rounds = new Float32Array(solid.length * 4);
  for (let n = 0; n < solid.length; n++) {
    const o = n * 9,
      w = n * 4;
    for (let q = 0; q < 3; q++) {
      const v = index[solid[n] + q] * 3;
      for (let k = 0; k < 3; k++) spots[o + q * 3 + k] = pos[v + k];
    }
    let far = 0;
    for (let k = 0; k < 3; k++) rounds[w + k] = (spots[o + k] + spots[o + 3 + k] + spots[o + 6 + k]) / 3;
    for (let q = o; q < o + 9; q += 3)
      far = Math.max(
        far,
        length3(spots[q] - rounds[w], spots[q + 1] - rounds[w + 1], spots[q + 2] - rounds[w + 2]),
      );
    rounds[w + 3] = (far + APART) ** 2;
    const ux = spots[o + 3] - spots[o],
      uy = spots[o + 4] - spots[o + 1],
      uz = spots[o + 5] - spots[o + 2],
      vx = spots[o + 6] - spots[o],
      vy = spots[o + 7] - spots[o + 1],
      vz = spots[o + 8] - spots[o + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx,
      l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1e-11) continue;
    planes[w] = x / l;
    planes[w + 1] = y / l;
    planes[w + 2] = z / l;
    planes[w + 3] = (spots[o] * x + spots[o + 1] * y + spots[o + 2] * z) / l;
  }
  return { spots, planes, rounds };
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
