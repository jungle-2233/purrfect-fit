// 치수를 반영한 강아지 몸을 "몸통 가운데 선을 따라 감은 관"으로 바꿔 둔다.
// 옷 틀은 모두 이 관 위에 얹는다. 좌표는 m, 위 +Y, 앞 +Z.
import { fitPos } from "../animated/fit.js";
import { blur, clamp, COLS, fill, length2, mix, smooth } from "./grid.js";
import { measureLegLoft, measureLoft } from "./loft.js";
import { curve, gentle, STEPS } from "./spine.js";

const ROWS = 132; // 앞뒤 방향 칸 수
const AXIS = [
  [-0.19, 0.241],
  [-0.15, 0.238],
  [-0.1, 0.232],
  [-0.03, 0.224],
  [0.05, 0.223],
  [0.105, 0.242],
  [0.14, 0.268],
  [0.175, 0.3],
  [0.2, 0.322],
  [0.226, 0.345],
]; // 몸통 가운데 선 [z, y]. 엉덩이 → 머리
export const NECK_SQUASH = 0.18; // 목둘레는 털을 꽤 누르고 맞는다
const LEG_Y = 0.15; // 이보다 아래는 다리로 본다
const STAY = { head: 1, neck2: 0.6, neck1: 0.15 }; // 뼈마다 바로 아래 뼈로 넘기는 몫
const LIMBS = { scap: "chest", upper: "chest", thigh: "pelvis" }; // 다리의 뼈와 그 위의 몸통 뼈
const HANGS = [0.004, 0.03]; // 털에서 이만큼(m) 떠서 늘어진 천은 다리를 덜 따라가고, 뒤의 값부터는 몸통만 따라간다
const LOOK_Z = 220;
const LOOK_Y = 180;

/**
 * @param dog { meta, reach, skin: { pos, bone, wgt }, fur } 강아지 파일에서 읽은 값 그대로
 * @param fit fitDog의 결과
 */
export function makeBody(dog, fit) {
  const { meta, skin } = dog,
    scale = fit.scale,
    names = meta.bones.map((b) => b.name),
    away = names.map((k) => /^(head|jaw|ear|tail|shin|hmeta|hpaw|fore|fmeta|fpaw)/.test(k)),
    at = (p) => fitPos(fit, p),
    inside = AXIS.map(([z, y]) => {
      const p = at([0, y, z]);
      return [p[2], p[1]];
    }),
    { line, total } = curve(gentle(inside, backOf(skin, at, away)));
  // 옆에서 본 자리(z, y) → 가장 가까운 가운데 선의 번호. 올마다 찾으면 느려서 미리 표로 만든다
  const z0 = line[0] - 0.12 * scale,
    z1 = line[STEPS * 4] + 0.1 * scale,
    y0 = 0,
    y1 = line[STEPS * 4 + 1] + 0.14 * scale,
    near = new Uint8Array(LOOK_Z * LOOK_Y);
  for (let i = 0; i < LOOK_Y; i++)
    for (let j = 0; j < LOOK_Z; j++) {
      const y = mix(y0, y1, (i + 0.5) / LOOK_Y),
        z = mix(z0, z1, (j + 0.5) / LOOK_Z);
      let best = 1e9,
        k = 0;
      for (let q = 0; q <= STEPS; q += 1) {
        const d = (line[q * 4] - z) ** 2 + (line[q * 4 + 1] - y) ** 2;
        if (d < best) {
          best = d;
          k = q;
        }
      }
      near[i * LOOK_Z + j] = k;
    }
  /** 점을 [가운데 선 자리 s, 둘레 각도(0~COLS), 가운데 선까지의 거리]로 바꾼다. */
  const out = [0, 0, 0],
    step = total / STEPS;
  function polar(x, y, z) {
    const i = clamp((((y - y0) / (y1 - y0)) * LOOK_Y) | 0, 0, LOOK_Y - 1),
      j = clamp((((z - z0) / (z1 - z0)) * LOOK_Z) | 0, 0, LOOK_Z - 1),
      k = near[i * LOOK_Z + j] * 4,
      dz = z - line[k],
      dy = y - line[k + 1],
      tz = line[k + 2],
      ty = line[k + 3];
    const down = -dy * tz + dz * ty;
    out[0] = (k / 4) * step + clamp(dz * tz + dy * ty, -step, step);
    out[2] = length2(x, down);
    let a = (Math.atan2(x, down) / (2 * Math.PI)) * COLS;
    if (a < 0) a += COLS;
    out[1] = a;
    return out;
  }
  /** polar의 반대 */
  function place(s, col, r, to = [0, 0, 0]) {
    const u = clamp(s / step, 0, STEPS - 1e-6),
      k = (u | 0) * 4,
      b = u - (u | 0),
      z = mix(line[k], line[k + 4], b),
      y = mix(line[k + 1], line[k + 5], b),
      tz = mix(line[k + 2], line[k + 6], b),
      ty = mix(line[k + 3], line[k + 7], b),
      g = (col / COLS) * 2 * Math.PI,
      c = Math.cos(g) * r,
      over = s - clamp(s, 0, total);
    to[0] = Math.sin(g) * r;
    to[1] = y - tz * c + ty * over;
    to[2] = z + ty * c + tz * over;
    return to;
  }

  // 피부 점을 치수에 맞는 자리로 옮기고 관 모양 격자에 모은다
  const n = skin.pos.length / 3,
    pos = new Float32Array(n * 3),
    id = (k) => names.indexOf(k),
    BODY = [
      "pelvis",
      "spine",
      "chest",
      "neck1",
      "neck2",
      "head",
      "scapL",
      "scapR",
      "upperL",
      "upperR",
      "thighL",
      "thighR",
    ].filter((k) => id(k) >= 0),
    slot = new Int8Array(names.length).fill(-1);
  BODY.forEach((k, i) => {
    slot[id(k)] = i;
  });
  const cells = ROWS * COLS,
    sum = new Float32Array(cells),
    weight = new Float32Array(cells),
    bones = BODY.map(() => new Float32Array(cells)),
    breath = new Float32Array(cells),
    LEG = { L: [], R: [] };
  for (let i = 0; i < n; i++) {
    const x = skin.pos[i * 3],
      y = skin.pos[i * 3 + 1],
      z = skin.pos[i * 3 + 2],
      p = at([x, y, z]);
    pos.set(p, i * 3);
    if (Math.abs(y - 0.125) < 0.004 && z > 0.03 && z < 0.16 && Math.abs(x) > 0.012)
      LEG[x > 0 ? "L" : "R"].push(p);
    if (y < LEG_Y) continue;
    const w = [skin.wgt[i * 4] / 255, skin.wgt[i * 4 + 1] / 255, 0];
    w[2] = Math.max(0, 1 - w[0] - w[1]);
    let off = 0;
    for (let k = 0; k < 3; k++) if (away[skin.bone[i * 4 + k]]) off += w[k];
    if (off > 0.5) continue;
    const [s, c, r] = polar(...p);
    if (r > 0.115 * scale * Math.max(1, fit.girth)) continue;
    const fi = clamp((s / total) * (ROWS - 1), 0, ROWS - 1.001),
      i0 = fi | 0,
      bi = fi - i0,
      j0 = c | 0,
      bj = c - j0;
    for (let q = 0; q < 4; q++) {
      const v = (q & 2 ? bi : 1 - bi) * (q & 1 ? bj : 1 - bj),
        e = (i0 + (q >> 1)) * COLS + ((j0 + (q & 1)) % COLS);
      sum[e] += v * r;
      weight[e] += v;
      breath[e] += (v * skin.wgt[i * 4 + 2]) / 255;
      for (let k = 0; k < 3; k++) {
        const b = slot[skin.bone[i * 4 + k]];
        if (b >= 0) bones[b][e] += v * w[k];
      }
    }
  }
  const has = weight.map((w) => (w > 0.05 ? 1 : 0)),
    [first, breathing, ...pulls] = fill([sum, breath, ...bones], weight, ROWS, COLS);
  let R = blur(first, ROWS, COLS, 2.2, 2.2);
  for (let i = 0; i < cells; i++) if (has[i]) R[i] = Math.max(R[i], first[i] - 0.0006);
  R = blur(R, ROWS, COLS, 1, 1);
  const W = pulls.map((grid) => blur(grid, ROWS, COLS, 2.5, 3)),
    B = blur(breathing, ROWS, COLS, 4, 5);
  // 고개를 깊이 숙이면 목은 옷에서 빠져나오고 옷의 목은 몸통 쪽에 남는다. 그래서 위쪽 목뼈의 몫을 아래쪽으로 넘긴다
  const passOn = (from, to, share) => {
    const [a, b] = [BODY.indexOf(from), BODY.indexOf(to)];
    for (let e = 0; e < cells; e++) {
      const moved = W[a][e] * share;
      W[a][e] -= moved;
      W[b][e] += moved;
    }
  };
  passOn("head", "neck2", STAY.head);
  passOn("neck2", "neck1", STAY.neck2);
  passOn("neck1", "chest", STAY.neck1);
  /** 격자의 값을 자리 사이에서 부드럽게 읽는다. */
  function read(g, s, c) {
    const fi = clamp((s / total) * (ROWS - 1), 0, ROWS - 1.001),
      i = fi | 0,
      b = fi - i,
      cc = c >= 0 && c < COLS ? wrapped(c) : ((c % COLS) + COLS) % COLS,
      j = cc | 0,
      d = cc - j,
      j1 = (j + 1) % COLS;
    return (
      (g[i * COLS + j] * (1 - d) + g[i * COLS + j1] * d) * (1 - b) +
      (g[(i + 1) * COLS + j] * (1 - d) + g[(i + 1) * COLS + j1] * d) * b
    );
  }

  const trunkOf = BODY.map((k) => BODY.indexOf(LIMBS[k.slice(0, -1)]));
  /** 옷감의 점 p가 뼈마다 따라가는 무게. s·c = 뼈를 읽을 몸의 자리 */
  function follow(s, c, p) {
    const w = W.map((g) => read(g, s, c)),
      [ps, pc, r] = polar(...p),
      off = smooth(HANGS[0] * scale, HANGS[1] * scale, r - read(R, ps, pc) - lay(ps, pc, 1));
    if (off)
      trunkOf.forEach((to, k) => {
        if (to < 0) return;
        w[to] += w[k] * off;
        w[k] *= 1 - off;
      });
    return w;
  }

  const along = (bone) => polar(...at(meta.bones[id(bone)].at))[0];
  const legLoft = measureLegLoft(dog, scale);
  const loft = measureLoft(dog, { away, at, polar, read, R, rows: ROWS, legY: LEG_Y, scale, total });
  const lay = (s, c, squash) => 0.0022 + squash * read(loft, s, c);
  const legs = ["L", "R"].map((k) => {
    const zs = LEG[k].map((p) => p[2]);
    const lo = Math.min(...zs),
      hi = Math.max(...zs);
    return {
      side: k === "L" ? 1 : -1,
      z: LEG[k].reduce((a, p) => a + p[2], 0) / zs.length,
      half: (hi - lo) / 2,
      loft: legLoft, // 다리털이 서 있는 높이
    };
  });
  return {
    dog, // 강아지 파일의 값
    fit, // 치수를 반영하는 값
    scale,
    total, // 가운데 선의 길이
    polar,
    place,
    at, // 원래 모형의 자리 → 치수를 반영한 자리
    pos, // 치수를 반영한 피부 점
    R, // 가운데 선에서 피부까지의 거리
    W, // 뼈마다의 무게
    B, // 숨 쉴 때 부푸는 정도
    boneIds: BODY.map(id),
    read,
    /** 피부에서 옷까지의 거리(m). squash = 털이 서 있던 높이 가운데 옷에 눌리고도 남는 몫 */
    lay,
    follow,
    legs, // 앞다리 두 개의 자리와 굵기
    withers: at([0, 0.306, 0.1]), // 목 뒤 아래쪽
    tail: along("tail0"), // 꼬리가 시작되는 자리 s
    head: along("head"), // 머리가 시작되는 자리 s
  };
}

/** 0 ~ COLS의 c를 한 바퀴 더했다 뺀다. 나머지(%)로 셈한 것과 끝자리까지 같고, 느린 나눗셈을 하지 않는다 */
function wrapped(c) {
  const over = c + COLS;
  return over < COLS * 2 ? over - COLS : 0;
}

/** 몸통의 등 가운데를 지나는 살 [z, y]. away = 뼈마다 몸통이 아닌지 */
function backOf({ pos, bone }, at, away) {
  const back = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const [x, y, z] = pos.slice(i * 3, i * 3 + 3);
    if (Math.abs(x) > 0.012 || y < 0.24 || away[bone[i * 4]]) continue;
    const p = at([x, y, z]);
    back.push([p[2], p[1]]);
  }
  return back;
}

/** s 자리에서 몸 둘레(m). 털이 squash만큼 눌린 겉을 잰다. */
export function girthAt(body, s, squash) {
  let sum = 0,
    px = 0,
    py = 0;
  for (let c = 0; c <= COLS; c++) {
    const r = body.read(body.R, s, c) + body.lay(s, c, squash),
      g = (c / COLS) * 2 * Math.PI,
      x = Math.sin(g) * r,
      y = Math.cos(g) * r;
    if (c) sum += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return sum;
}

/**
 * 목솔기가 놓일 자리 s. 목 뒤 아래쪽에서 시작해 옷의 목둘레가 들어맞는 곳까지 올라간다.
 * give = 목둘레가 조금 작아도 늘어나서 맞는 정도, collar = 목솔기 위로 세운 목의 높이(m)
 */
export function neckSeam(body, neckLen, give, collar = 0) {
  const top = COLS / 2,
    backZ = (s) => body.place(s, top, body.read(body.R, s, top))[2];
  let base = 0;
  while (base < body.total - 0.004 && backZ(base) < body.withers[2] - 0.004) base += 0.002;
  // 옷의 목이 좁아도 옷깃이 머리 속으로 들어가지는 않는다
  const highest = Math.max(
    base,
    Math.min(base + 0.045 * body.scale, body.head + 0.003 * body.scale - collar),
  );
  let neck = base;
  while (neck < highest && girthAt(body, neck, NECK_SQUASH) > neckLen * give) neck += 0.001;
  return neck;
}
