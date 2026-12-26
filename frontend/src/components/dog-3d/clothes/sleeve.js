// 소매: 몸통 옷의 앞다리 구멍에서 시작해 앞다리를 감싸고 내려오는 관
import { clamp, mix, smooth } from "./grid.js";
import { makeRelief } from "./relief.js";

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

/** grow = 앞다리 구멍이 커진 배수. 소매도 그만큼 넓다. fabric = 무늬를 cm로 붙이는 함수(fabric.js)
 * ring(각도, 더 바깥으로) = 몸통 옷의 구멍 가장자리. 바깥쪽 0, 앞쪽 AROUND/4 */
export function makeSleeve(body, leg, ring, item, size, fabric, grow) {
  const { mid, wide, found } = measureLeg(body, leg.side),
    S = body.scale,
    thick = (item.material.thicknessMm ?? 2) / 1000,
    gap = 0.002 + leg.loft * 0.35 + thick * 0.5 + leg.half * (grow - 1),
    start = Array.from({ length: AROUND }, (_, e) => ring((e / AROUND) * 2 * Math.PI)),
    tuck = start.map((_, e) => ring((e / AROUND) * 2 * Math.PI, 0.14)), // 몸판 밑으로 들어가는 시접. 두꺼운 옷도 솔기가 벌어져 보이지 않는다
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
  // 소매 끝 띠(시보리)는 몸통의 밑단 띠와 같은 옷감이고 다리에 더 붙는다
  const { cuff = 0 } = item.shape,
    from = cuff ? Math.round(DOWN * (1 - cuff)) : DOWN + 3, // 띠가 시작되는 줄
    quilted = makeRelief(item.relief),
    long = Math.max(0.01, topY - cuffY),
    whole = { pos: [], uv: [], band: [], edge: [], binds: [] },
    rows = [];
  for (let i = -1; i < DOWN + 3; i++) {
    const over = Math.max(0, i - DOWN),
      t = clamp(i / DOWN, 0, 1),
      k = smooth(0, 0.55, t),
      row = [];
    for (let e = 0; e < AROUND; e++) {
      const a = start[e],
        y = mix(a[1], cuffY, t) + over * 0.004,
        q = legAt(
          Math.min(y, mid[LEVELS - 1][1]),
          e,
          gap +
            0.004 * S * (0.4 + 0.6 * t) * (cuff ? 1 - 0.9 * smooth(from - 1, from + 1, i) : 1) +
            (cuff ? 0.0035 * S * smooth(0.35, 0.8, t) * (1 - smooth(from - 2, from + 1, i)) : 0) + // 띠 바로 위는 불룩하다
            (i < from ? quilted((e / AROUND) * 0.12, t * long) * smooth(0, 0.2, t) * 0.8 : 0) -
            over * (thick * 0.6 + 0.0008),
        ),
        bulge = Math.sin(Math.PI * t) * 0.002;
      row.push([
        mix(a[0], q[0], k) + bulge * leg.side * Math.max(0, Math.cos((e / AROUND) * 6.283)),
        y,
        mix(a[2], q[2], k),
      ]);
    }
    if (i < 0) row.splice(0, AROUND, ...tuck);
    rows.push(row);
    for (let c = 0; c <= AROUND; c++) {
      const e = c % AROUND,
        turn = Math.abs((((c / AROUND) * 2 + 0.5) % 2) - 1);
      whole.pos.push(...row[e]);
      whole.edge.push(1, 9);
      // 옆선 가까이의 옷감에서 소매 폭만큼 읽는다
      const u = fabric.u(1, 0.5 + (turn - 0.5) * 0.72, fabric.photo.chestCm),
        cloth = 1 - fabric.v(fabric.photo.backCm * 0.34 + t * size.sleeveCm);
      whole.uv.push(u, cloth);
      whole.band.push(u, fabric.hasBand ? 1 - fabric.band((i - from) / (DOWN + 3 - from)) : cloth);
    }
  }
  // 뼈: 가까운 다리 살의 값을 섞는다
  const { skin } = body.dog,
    near = found.filter((_, i) => i % 2 === 0);
  for (let i = 0; i < whole.pos.length; i += 3) {
    const total = new Map();
    const away = near.map(
        ([, x, y, z]) => (x - whole.pos[i]) ** 2 + (y - whole.pos[i + 1]) ** 2 + (z - whole.pos[i + 2]) ** 2,
      ),
      least = away.reduce((a, d) => Math.min(a, d), 9);
    let breath = 0,
      sum = 0;
    for (let k = 0; k < near.length; k++) {
      const v = near[k][0],
        d = away[k] - least; // 가장 가까운 살에서부터 재서, 털이 길어 소매가 멀리 떠 있어도 빈 값이 없다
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
    whole.binds.push([[...total].map(([id, w]) => [w, id]), sum ? breath / sum : 0]);
  }
  /** 줄 a부터 b까지를 조각 하나로 자른다. 맨 앞은 시접(-1)이다 */
  const slice = (a, b, how, uv = whole.uv) => {
    const cut = (list, n) => list.slice((a + 1) * (AROUND + 1) * n, (b + 2) * (AROUND + 1) * n);
    return {
      pos: cut(whole.pos, 3),
      uv: cut(uv, 2),
      edge: cut(whole.edge, 2),
      binds: cut(whole.binds, 1),
      cols: AROUND + 1,
      rows: b - a + 1,
      flip: leg.side > 0,
      how,
    };
  };
  const last = DOWN + 2,
    parts = cuff
      ? [slice(-1, from, [0, 0]), slice(from, last, [item.material.trim ? 1 : 0, 0], whole.band)]
      : [slice(-1, last, [0, 0])];
  return { parts, cuff: rows.at(-3) };
}
