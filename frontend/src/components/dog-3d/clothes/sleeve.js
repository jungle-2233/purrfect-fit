// 소매: 몸통 옷의 앞다리 구멍에서 시작해 앞다리를 감싸고 내려오는 관
import { clamp, mix, smooth } from "./grid.js";

const AROUND = 48;
const DOWN = 24;
const LOW_Y = 0.045; // 강아지 파일의 원래 자리에서 다리로 보는 높이
const HIGH_Y = 0.15;
const LEVELS = 22;

/** 다리를 높이마다 잰다: 가운데 자리와 방향별 굵기 */
function measureLeg(body, side) {
  const { skin } = body.dog,
    sum = Array.from({ length: LEVELS }, () => [0, 0, 0, 0]),
    found = [];
  for (let i = 0; i < skin.pos.length / 3; i++) {
    const x = skin.pos[i * 3],
      y = skin.pos[i * 3 + 1],
      z = skin.pos[i * 3 + 2];
    if (x * side < 0.006 || z < 0.015 || z > 0.16 || y < LOW_Y - 0.004 || y > HIGH_Y + 0.05) continue;
    const p = [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]];
    found.push([i, ...p]);
    const k = Math.round(((y - LOW_Y) / (HIGH_Y - LOW_Y)) * (LEVELS - 1));
    if (k >= 0 && k < LEVELS) {
      sum[k][0] += p[0];
      sum[k][1] += p[1];
      sum[k][2] += p[2];
      sum[k][3]++;
    }
  }
  const mid = sum.map(([x, y, z, n]) => [x / n, y / n, z / n]),
    wide = Array.from({ length: LEVELS }, () => new Float32Array(AROUND)),
    count = wide.map(() => new Float32Array(AROUND));
  for (const [i, px, , pz] of found) {
    const y = skin.pos[i * 3 + 1],
      k = Math.round(((y - LOW_Y) / (HIGH_Y - LOW_Y)) * (LEVELS - 1));
    if (k < 0 || k >= LEVELS) continue;
    const dx = px - mid[k][0],
      dz = pz - mid[k][2],
      a = ((Math.atan2(dz, dx * side) / (2 * Math.PI) + 1) % 1) * AROUND,
      j = Math.round(a) % AROUND;
    for (let q = -2; q <= 2; q++) {
      const w = Math.exp((-q * q) / 2),
        e = (j + q + AROUND) % AROUND;
      wide[k][e] += w * Math.hypot(dx, dz);
      count[k][e] += w;
    }
  }
  wide.forEach((row, k) => {
    const all = row.reduce((a, v) => a + v, 0) / (count[k].reduce((a, v) => a + v, 0) || 1);
    for (let e = 0; e < AROUND; e++) row[e] = count[k][e] ? row[e] / count[k][e] : all;
  });
  for (let n = 0; n < 2; n++)
    for (let e = 0; e < AROUND; e++)
      for (let k = 1; k < LEVELS - 1; k++)
        wide[k][e] = (wide[k - 1][e] + wide[k][e] * 2 + wide[k + 1][e]) / 4;
  return { mid, wide, found };
}

/** ring(각도) = 몸통 옷의 구멍 가장자리. 바깥쪽 0, 앞쪽 AROUND/4 */
export function makeSleeve(body, leg, ring, item, size, backLen) {
  const { mid, wide, found } = measureLeg(body, leg.side),
    S = body.scale,
    thick = (item.material.thicknessMm ?? 2) / 1000,
    gap = body.press * 0.8 + thick,
    start = Array.from({ length: AROUND }, (_, e) => ring((e / AROUND) * 2 * Math.PI)),
    topY = Math.max(...start.map((p) => p[1]));
  const cuffY = clamp(topY - size.sleeveCm / 100, mid[0][1], mid[LEVELS - 2][1]),
    level = (y) => {
      let k = 0;
      while (k < LEVELS - 2 && mid[k + 1][1] < y) k++;
      return k + clamp((y - mid[k][1]) / (mid[k + 1][1] - mid[k][1]), 0, 1);
    };
  const legAt = (y, e, off) => {
    const u = Math.min(level(y), LEVELS - 1.001),
      k = u | 0,
      b = u - k,
      r = mix(wide[k][e], wide[k + 1][e], b) + off,
      g = (e / AROUND) * 2 * Math.PI;
    return [
      mix(mid[k][0], mid[k + 1][0], b) + Math.cos(g) * r * leg.side,
      y,
      mix(mid[k][2], mid[k + 1][2], b) + Math.sin(g) * r,
    ];
  };
  const part = { pos: [], uv: [], edge: [], binds: [], cols: AROUND + 1, rows: DOWN + 3, flip: leg.side > 0 },
    rows = [];
  for (let i = 0; i < DOWN + 3; i++) {
    const over = Math.max(0, i - DOWN),
      t = Math.min(1, i / DOWN),
      k = smooth(0, 0.55, t),
      row = [];
    for (let e = 0; e < AROUND; e++) {
      const a = start[e],
        y = mix(a[1], cuffY, t) + over * 0.004,
        q = legAt(
          Math.min(y, mid[LEVELS - 1][1]),
          e,
          gap + 0.004 * S * (0.4 + 0.6 * t) - over * (thick * 0.6 + 0.0008),
        ),
        bulge = Math.sin(Math.PI * t) * 0.002;
      row.push([
        mix(a[0], q[0], k) + bulge * leg.side * Math.max(0, Math.cos((e / AROUND) * 6.283)),
        y,
        mix(a[2], q[2], k),
      ]);
    }
    rows.push(row);
    for (let c = 0; c <= AROUND; c++) {
      const e = c % AROUND,
        turn = Math.abs((((c / AROUND) * 2 + 0.5) % 2) - 1);
      part.pos.push(...row[e]);
      part.edge.push(1, 9);
      part.uv.push(0.75 + (turn - 0.5) * 0.36, 1 - (0.34 + ((t * size.sleeveCm) / 100 / backLen) * 0.9));
    }
  }
  // 뼈: 가까운 다리 살의 값을 섞는다
  const { skin } = body.dog,
    near = found.filter((_, i) => i % 2 === 0);
  for (let i = 0; i < part.pos.length; i += 3) {
    const total = new Map();
    let breath = 0,
      sum = 0;
    for (const [v, x, y, z] of near) {
      const d = (x - part.pos[i]) ** 2 + (y - part.pos[i + 1]) ** 2 + (z - part.pos[i + 2]) ** 2;
      if (d > 0.0016 * S) continue;
      const w = Math.exp(-d / (0.00012 * S));
      sum += w;
      breath += (w * skin.wgt[v * 4 + 2]) / 255;
      const a = skin.wgt[v * 4] / 255,
        b = skin.wgt[v * 4 + 1] / 255;
      [a, b, Math.max(0, 1 - a - b)].forEach((m, k) => {
        const id = skin.bone[v * 4 + k];
        total.set(id, (total.get(id) ?? 0) + w * m);
      });
    }
    part.binds.push([[...total].map(([id, w]) => [w, id]), sum ? breath / sum : 0]);
  }
  /** 이 소매가 덮는 털인가: 덮이면 그 자리 소매의 굵기, 아니면 null */
  const cuff = cuffY + 0.002,
    reach = 0.05 * S;
  function covers(x, y, z) {
    if (y < cuff || y > topY || x * leg.side < 0) return null;
    const u = Math.min(level(y), LEVELS - 1.001),
      k = u | 0,
      b = u - k,
      dx = (x - mix(mid[k][0], mid[k + 1][0], b)) * leg.side,
      dz = z - mix(mid[k][2], mid[k + 1][2], b),
      r = Math.hypot(dx, dz);
    if (r > reach) return null;
    const a = ((Math.atan2(dz, dx) / (2 * Math.PI) + 1) % 1) * AROUND,
      e = Math.round(a) % AROUND;
    if (y > start[e][1] + 0.002) return null;
    const t = clamp((start[e][1] - y) / (start[e][1] - cuffY), 0, 1) * DOWN,
      i = Math.min(DOWN - 1, t | 0),
      p = rows[i][e],
      q = rows[i + 1][e],
      f = t - i,
      cx = (mix(p[0], q[0], f) - mix(mid[k][0], mid[k + 1][0], b)) * leg.side,
      cz = mix(p[2], q[2], f) - mix(mid[k][2], mid[k + 1][2], b);
    return [r, Math.hypot(cx, cz), y - cuff];
  }
  return { part, covers };
}
