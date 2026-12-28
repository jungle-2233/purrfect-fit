// 소매가 감쌀 앞다리의 모양을 잰다.
import { clamp, mix } from "./grid.js";

const LOW_Y = 0.045; // 강아지 파일의 원래 자리에서 다리로 보는 높이
const HIGH_Y = 0.15;
const LEVELS = 22;
const LEG_CELLS = 48; // 다리 굵기를 재는 방향의 수

/** 앞다리로 보는 곳 */
const FORE = {
  lowY: LOW_Y,
  highY: HIGH_Y,
  mine: (x, y, z) => x > 0.006 && z > 0.015 && z < 0.16 && y < HIGH_Y + 0.05,
};
/**
 * 다리를 높이마다 잰다. mid = 가운데 자리, wide = 방향별 굵기, found = 다리 살의 [점 번호, x, y, z]. side = 1이면 왼쪽, -1이면 오른쪽
 * @param where 강아지 파일의 원래 자리에서 다리로 보는 곳. lowY~highY = 재는 높이, mine(가운데에서 옆으로 잰 x, y, z, 살의 번호) => 이 다리의 살인지
 */
export function measureLeg(body, side, { lowY, highY, mine } = FORE) {
  const { skin } = body.dog,
    sum = Array.from({ length: LEVELS }, () => [0, 0, 0, 0]),
    found = [];
  for (let i = 0; i < skin.pos.length / 3; i++) {
    const x = skin.pos[i * 3],
      y = skin.pos[i * 3 + 1],
      z = skin.pos[i * 3 + 2];
    if (y < lowY - 0.004 || !mine(x * side, y, z, i)) continue;
    const p = [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]];
    found.push([i, ...p]);
    const k = Math.round(((y - lowY) / (highY - lowY)) * (LEVELS - 1));
    if (k >= 0 && k < LEVELS) {
      sum[k][0] += p[0];
      sum[k][1] += p[1];
      sum[k][2] += p[2];
      sum[k][3]++;
    }
  }
  const mid = sum.map(([x, y, z, n]) => [x / n, y / n, z / n]),
    wide = Array.from({ length: LEVELS }, () => new Float32Array(LEG_CELLS)),
    count = wide.map(() => new Float32Array(LEG_CELLS));
  for (const [i, px, , pz] of found) {
    const y = skin.pos[i * 3 + 1],
      k = Math.round(((y - lowY) / (highY - lowY)) * (LEVELS - 1));
    if (k < 0 || k >= LEVELS) continue;
    const dx = px - mid[k][0],
      dz = pz - mid[k][2],
      a = ((Math.atan2(dz, dx * side) / (2 * Math.PI) + 1) % 1) * LEG_CELLS,
      j = Math.round(a) % LEG_CELLS;
    for (let q = -2; q <= 2; q++) {
      const w = Math.exp((-q * q) / 2),
        e = (j + q + LEG_CELLS) % LEG_CELLS;
      wide[k][e] += w * Math.hypot(dx, dz);
      count[k][e] += w;
    }
  }
  wide.forEach((row, k) => {
    const all = row.reduce((a, v) => a + v, 0) / (count[k].reduce((a, v) => a + v, 0) || 1);
    for (let e = 0; e < LEG_CELLS; e++) row[e] = count[k][e] ? row[e] / count[k][e] : all;
  });
  for (let n = 0; n < 2; n++)
    for (let e = 0; e < LEG_CELLS; e++)
      for (let k = 1; k < LEVELS - 1; k++)
        wide[k][e] = (wide[k - 1][e] + wide[k][e] * 2 + wide[k + 1][e]) / 4;
  return { mid, wide, found };
}

/** 다리를 감싸는 자리. (높이, 방향, 살에서 떨어진 거리) => 점. 방향 0 = 바깥쪽, 0.25 = 앞쪽 */
export function legTube({ mid, wide }, side) {
  const level = (y) => {
    let k = 0;
    while (k < LEVELS - 2 && mid[k + 1][1] < y) k++;
    return k + clamp((y - mid[k][1]) / (mid[k + 1][1] - mid[k][1]), 0, 1);
  };
  return (y, turn, off) => {
    const u = Math.min(level(y), LEVELS - 1.001),
      k = u | 0,
      b = u - k,
      a = (((turn % 1) + 1) % 1) * LEG_CELLS,
      [j, j1] = [a | 0, ((a | 0) + 1) % LEG_CELLS],
      r = mix(mix(wide[k][j], wide[k][j1], a - j), mix(wide[k + 1][j], wide[k + 1][j1], a - j), b) + off,
      g = turn * 2 * Math.PI;
    return [
      mix(mid[k][0], mid[k + 1][0], b) + Math.cos(g) * r * side,
      y,
      mix(mid[k][2], mid[k + 1][2], b) + Math.sin(g) * r,
    ];
  };
}
