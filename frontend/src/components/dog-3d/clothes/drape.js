// 옷에 닿는 긴 털(귀털, 수염, 목털)을 옷 위에 눕힌다. 털은 닿는 곳까지는 원래대로 내려오고, 그다음은 옷을 따라 흘러내린다.
import { clamp } from "./grid.js";

const NEAR = 0.0018; // 옷에서 이만큼(m) 떠서 눕는다
const BEND = 8; // 마디가 길수록 옷의 볼록한 곳을 가로지르므로 더 띄운다. 띄우는 거리 = 마디 길이² × BEND
const FAR = 0.006; // 아무리 길어도 이만큼까지만 띄운다
const FALL = 0.35; // 옷에 똑바로 부딪친 털이 아래로 흘러내리는 정도
const TRIES = 6;

/**
 * P에 담긴 털 한 올의 점들을 옷 밖에 눕힌 자리로 바꾼다. 마디의 길이는 그대로다.
 * @param P 뿌리부터 털끝까지 점 K개의 자리. 여기에 덮어쓴다
 * @param grid makeClothGrid의 결과
 * @param rise 털마다 조금씩 다른 값(0~1). 털이 한 겹으로 붙지 않게 한다
 * @returns 옷에 걸리지 않고 놓인 데까지의 점 번호. K - 1이면 털끝까지 다 놓였다
 */
export function drape(P, K, grid, rise) {
  let [fx, fy, fz] = P; // 옮기기 전의 앞 점
  for (let k = 1; k < K; k++) {
    const o = k * 3,
      [ax, ay, az] = [P[o - 3], P[o - 2], P[o - 1]],
      [gx, gy, gz] = [P[o], P[o + 1], P[o + 2]],
      long = Math.hypot(gx - fx, gy - fy, gz - fz),
      gap = Math.min(FAR, NEAR + long * long * BEND) * (1 + rise);
    let [dx, dy, dz] = [gx - fx, gy - fy, gz - fz],
      free = long < 1e-7;
    [fx, fy, fz] = [gx, gy, gz];
    for (let n = 0; n < TRIES && !free; n++) {
      const reach = 1 + gap / long,
        t = grid.cross(ax, ay, az, ax + dx * reach, ay + dy * reach, az + dz * reach);
      if (t < 0) {
        free = true;
        break;
      }
      // 부딪친 자리의 바로 위에서 옷을 따라 남은 길이만큼 간다
      const v = grid.hit.vertex * 3,
        turn = grid.nor[v] * dx + grid.nor[v + 1] * dy + grid.nor[v + 2] * dz > 0 ? -1 : 1,
        nx = grid.nor[v] * turn,
        ny = grid.nor[v + 1] * turn,
        nz = grid.nor[v + 2] * turn,
        go = Math.min(1, t * reach),
        into = dx * nx + dy * ny + dz * nz,
        drop = -FALL * clamp(-into / long, 0, 1) * long;
      let [sx, sy, sz] = [
        dx - nx * into - nx * ny * drop,
        dy - ny * into + (1 - ny * ny) * drop,
        dz - nz * into - nz * ny * drop,
      ];
      const slide = ((1 - go) * long) / (Math.hypot(sx, sy, sz) || 1),
        off = gap * (1 + n * 0.5);
      [sx, sy, sz] = [
        dx * go + sx * slide + nx * off,
        dy * go + sy * slide + ny * off,
        dz * go + sz * slide + nz * off,
      ];
      const scale = long / (Math.hypot(sx, sy, sz) || 1);
      [dx, dy, dz] = [sx * scale, sy * scale, sz * scale];
    }
    P[o] = ax + dx;
    P[o + 1] = ay + dy;
    P[o + 2] = az + dz;
    if (!free) return k - 1;
  }
  return K - 1;
}
