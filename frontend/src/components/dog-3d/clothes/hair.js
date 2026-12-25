// 옷에 닿는 털과 살을 찾는다. 옷의 실제 모양과 견주므로 옷의 종류나 품종이 달라도 그대로 쓴다.
import { rimDistance } from "./cloth-grid.js";
import { clamp, mix, smooth } from "./grid.js";

const CELL = 0.008; // 표의 칸 크기(m)
const LIFTS = [0.1, 0.2, 0.32, 0.46, 0.6]; // 옷 위로 넘어가게 털을 들어 보는 정도
export const LIFT_MAX = 0.6; // dog.js의 셰이더도 같은 값을 쓴다
const DRAWN = [2, 3, 5, 6, 8]; // 화면에 털을 그릴 때 잇는 점(dog.js의 SOME). 뿌리는 뺐다
const FREE = /^(head|jaw|ear|tail)/; // 옷과 따로 움직이는 곳
/** 가장자리에서 깊이 들어가 안 보이는지. 옷이 떠 있을수록 틈으로 더 깊은 곳까지 보인다 */
const deep = (rim, gap) => rim > 0.012 + 2 * Math.max(gap, 0);

/**
 * 살의 점마다 옷에 덮였는지 본다.
 * @returns under: 점마다 0 = 안 덮임, 1 = 가장자리 가까이 덮임, 2 = 깊이 덮여 안 보임. at(x, y, z): 그 둘레 살이 덮인 정도
 */
export function coverSkin(body, grid, rims) {
  const { pos } = body,
    { nor, bone, wgt } = body.dog.skin,
    far = 0.09 * body.scale,
    n = pos.length / 3,
    under = new Uint8Array(n),
    free = body.dog.meta.bones.map((b) => FREE.test(b.name)),
    lo = grid.lo.map((v) => v - 0.03),
    size = grid.hi.map((v, k) => Math.ceil((v + 0.03 - lo[k]) / CELL) + 2),
    cells = size[0] * size[1] * size[2],
    weight = new Float32Array(cells),
    sums = [0, 1, 2].map(() => new Float32Array(cells)); // 덮임, 옷까지의 거리, 가장자리까지의 거리
  for (let v = 0; v < n; v++) {
    const o = v * 3,
      [x, y, z] = [pos[o], pos[o + 1], pos[o + 2]],
      gx = (x - lo[0]) / CELL,
      gy = (y - lo[1]) / CELL,
      gz = (z - lo[2]) / CELL;
    if (gx < 0 || gy < 0 || gz < 0 || gx > size[0] - 2 || gy > size[1] - 2 || gz > size[2] - 2) continue;
    let loose = 0;
    for (let k = 0; k < 3; k++) {
      const w = k < 2 ? wgt[v * 4 + k] : 255 - wgt[v * 4] - wgt[v * 4 + 1];
      if (free[bone[v * 4 + k]]) loose += w;
    }
    if (loose > 127) continue;
    const l = Math.hypot(nor[v * 4], nor[v * 4 + 1], nor[v * 4 + 2]) || 1,
      a = nor[v * 4] / l,
      b = nor[v * 4 + 1] / l,
      c = nor[v * 4 + 2] / l;
    let covered = 0,
      gap = 0,
      rim = 0;
    for (let d = -0.0005; d < far; d += CELL) {
      const t = grid.cross(
        x + a * d,
        y + b * d,
        z + c * d,
        x + a * (d + CELL),
        y + b * (d + CELL),
        z + c * (d + CELL),
      );
      if (t < 0) continue;
      if (grid.hit.out) {
        covered = 1;
        gap = d + t * CELL;
        rim = grid.hit.rim;
      }
      break;
    }
    // 살이 옷보다 조금 튀어나온 곳: 바로 밑에 옷이 있으면 덮인 것으로 본다
    if (!covered) {
      const t = grid.cross(x, y, z, x - a * 0.01, y - b * 0.01, z - c * 0.01);
      if (t >= 0 && !grid.hit.out) {
        covered = 1;
        gap = -0.01 * t;
        rim = grid.hit.rim;
      } else rim = rimDistance(rims, x, y, z);
    }
    under[v] = covered ? (deep(rim, gap) ? 2 : 1) : 0;
    const [i, j, k] = [gx | 0, gy | 0, gz | 0];
    for (let q = 0; q < 8; q++) {
      const w = (q & 1 ? gx - i : 1 - gx + i) * (q & 2 ? gy - j : 1 - gy + j) * (q & 4 ? gz - k : 1 - gz + k),
        e = ((i + (q & 1)) * size[1] + j + ((q >> 1) & 1)) * size[2] + k + (q >> 2);
      weight[e] += w;
      sums[0][e] += w * covered;
      sums[1][e] += w * gap;
      sums[2][e] += w * rim;
    }
  }
  const found = { covered: 0, gap: 0, rim: 1 };
  function at(x, y, z) {
    const i = Math.round((x - lo[0]) / CELL),
      j = Math.round((y - lo[1]) / CELL),
      k = Math.round((z - lo[2]) / CELL),
      e = (i * size[1] + j) * size[2] + k,
      inside = i >= 0 && j >= 0 && k >= 0 && i < size[0] && j < size[1] && k < size[2],
      w = inside ? weight[e] : 0;
    found.covered = w ? sums[0][e] / w : 0;
    found.gap = found.covered ? sums[1][e] / w / found.covered : 0;
    found.rim = w ? sums[2][e] / w : 1;
    return found;
  }
  return { under, at };
}

/**
 * from번째부터 to번째 앞까지의 털마다 out에 네 값(0~255)을 적는다.
 * [잘리는 정도(255 = 안 보임), 옷 위로 들리는 정도, 옷 가장자리에 붙어 그늘지는 정도, 옷 밑에서 자란 털인지]
 * @param look { curl, long } 사진에서 읽은 곱슬함과 털 길이. 기본은 둘 다 1
 */
export function fitFur(body, grid, cover, fur, look, out, from, to) {
  const { meta, reach } = body.dog,
    { root, bone, wgt, pts, nor } = fur,
    K = meta.K,
    [lx, ly, lz] = meta.lo,
    [sx, sy, sz] = meta.size,
    { lo, hi } = grid,
    free = meta.bones.map((b) => FREE.test(b.name)),
    P = new Float64Array(K * 3), // 털의 점들
    N = [0, 0, 0];
  let where = 0; // 옷을 만난 자리(점 번호)
  /** 털을 lift만큼 들었을 때 뿌리부터 따라가며 처음 만나는 옷. 0 = 안 만남, 1 = 안에서 밖으로, -1 = 밖에서 안으로 */
  function meet(lift) {
    let [ax, ay, az] = P;
    for (let k = 1; k < K; k++) {
      const up = (lift * k) / (K - 1),
        bx = P[k * 3] + N[0] * up,
        by = P[k * 3 + 1] + N[1] * up,
        bz = P[k * 3 + 2] + N[2] * up,
        t = grid.cross(ax, ay, az, bx, by, bz);
      if (t >= 0) {
        where = k - 1 + t;
        return grid.hit.out ? 1 : -1;
      }
      ax = bx;
      ay = by;
      az = bz;
    }
    return 0;
  }
  /** 화면에 그리는 모양대로 따라가며 처음 만나는 옷까지의 길이(0~1). 안 만나면 1 */
  function drawn(keep, lift) {
    let [ax, ay, az] = P;
    for (const point of DRAWN) {
      const u = (point / 8) * (K - 1) * keep,
        k = Math.min(K - 2, u | 0),
        up = (lift * u) / (K - 1),
        [ex, ey, ez] = [0, 1, 2].map((a) => mix(P[k * 3 + a], P[k * 3 + 3 + a], u - k) + N[a] * up),
        steps = Math.max(1, Math.ceil(Math.hypot(ex - ax, ey - ay, ez - az) / 0.006));
      const [fx, fy, fz] = [ax, ay, az];
      for (let q = 1; q <= steps; q++) {
        const [bx, by, bz] = [mix(fx, ex, q / steps), mix(fy, ey, q / steps), mix(fz, ez, q / steps)];
        if (grid.cross(ax, ay, az, bx, by, bz) >= 0) {
          const before = point === DRAWN[0] ? 0 : DRAWN[DRAWN.indexOf(point) - 1];
          return (keep * mix(before, point, (q - 1) / steps)) / 8;
        }
        ax = bx;
        ay = by;
        az = bz;
      }
    }
    return 1;
  }
  /** 그린 모양이 옷을 스치면 닿기 전까지만 남긴다. */
  function trim(b) {
    const lift = (out[b + 1] / 255) * LIFT_MAX;
    for (let n = 0; n < 3 && out[b] < 255; n++) {
      const keep = 1 - out[b] / 255,
        reach = drawn(keep, lift);
      if (reach >= keep) return;
      out[b] = cut(Math.min(reach, keep * 0.9));
    }
  }
  /** 털끝 위에도 옷이 있는지. 가장자리 밖으로 빠져나온 털은 아니다 */
  const roofed = (x, y, z, n, len) => {
    const far = (0.04 * body.scale) / len;
    return grid.cross(x, y, z, x + n[0] * far, y + n[1] * far, z + n[2] * far) >= 0;
  };
  for (let i = from; i < to; i++) {
    const b = i * 4;
    out[b] = out[b + 1] = out[b + 2] = out[b + 3] = 0;
    const at = [
        (root[b] / 65535) * sx + lx,
        (root[b + 1] / 65535) * sy + ly,
        (root[b + 2] / 65535) * sz + lz,
      ],
      p = body.at(at),
      len = (root[b + 3] / 65535) * reach * body.scale * look.long;
    if (
      p[0] < lo[0] - len ||
      p[0] > hi[0] + len ||
      p[1] < lo[1] - len ||
      p[1] > hi[1] + len ||
      p[2] < lo[2] - len ||
      p[2] > hi[2] + len
    )
      continue;
    const w0 = wgt[b],
      w1 = wgt[b + 1],
      loose =
        (free[bone[b]] ? w0 : 0) + (free[bone[b + 1]] ? w1 : 0) + (free[bone[b + 2]] ? 255 - w0 - w1 : 0) >
        127,
      skin = loose ? null : cover.at(p[0], p[1], p[2]),
      covered = skin !== null && skin.covered > 0.5;
    if (covered && (skin.gap < 0 || deep(skin.rim, skin.gap))) {
      out[b] = out[b + 3] = 255;
      continue;
    }
    const nl = Math.hypot(nor[b], nor[b + 1], nor[b + 2]) || 1;
    for (let k = 0; k < 3; k++) N[k] = (nor[b + k] / nl) * len;
    for (let k = 0; k < K; k++) {
      const v = pts[i * K + k];
      P[k * 3] = ((v & 511) / 255 - 1) * len;
      P[k * 3 + 1] = (((v >> 9) & 511) / 255 - 1) * len;
      P[k * 3 + 2] = (((v >> 18) & 511) / 255 - 1) * len;
    }
    if (look.curl < 1) straighten(P, K, at, N, len, look.curl);
    for (let k = 0; k < K; k++) for (let a = 0; a < 3; a++) P[k * 3 + a] += p[a];
    let side = meet(0),
      lift = 0;
    if (covered) {
      // 옷 밑에서 자란 털: 옷에 닿기 조금 전에 자른다
      if (side) out[b] = cut(where / (K - 1) - 0.003 / len);
      const e = (K - 1) * 3;
      if (side || roofed(P[e], P[e + 1], P[e + 2], N, len)) out[b + 3] = 255;
      trim(b);
      continue;
    }
    // 옷 밖에서 자란 털: 옷 속으로 들어가면 들어 올려 옷 위로 넘긴다. 그래도 들어가면 옷에 닿는 데까지만 남긴다
    for (let q = 0; side < 0 && q < LIFTS.length; q++) side = meet((lift = LIFTS[q]));
    out[b + 1] = Math.round((lift / LIFT_MAX) * 255);
    if (side) out[b] = cut(where / (K - 1));
    trim(b);
    if (skin) out[b + 2] = Math.round(255 * (1 - smooth(0, 0.022, skin.rim)));
  }
}

const cut = (keep) => (keep < 0.06 ? 255 : Math.round(255 * (1 - clamp(keep, 0, 1))));

/** 곱슬을 편 털의 자리. dog.js의 셰이더(LOOK)와 같은 계산이다. 하나를 고치면 다른 하나도 고친다. */
function straighten(P, K, at, N, len, curl) {
  const e = (K - 1) * 3,
    tip = [P[e], P[e + 1], P[e + 2]],
    far = Math.hypot(...tip) + 1e-6,
    n = N.map((v) => v / (len || 1)),
    f = unit(flow(at)),
    d = f[0] * n[0] + f[1] * n[1] + f[2] * n[2],
    along = unit(f.map((v, k) => v - n[k] * d)),
    lay = unit(tip.map((v, k) => (v / far) * 0.45 + along[k] * 0.75 + n[k] * 0.28)).map(
      (v) => v * far * 1.15,
    );
  for (let k = 0; k < K; k++) {
    const t = k / (K - 1);
    for (let a = 0; a < 3; a++) P[k * 3 + a] = mix(lay[a] * t * mix(1.12, 1, t), P[k * 3 + a], curl);
  }
}
const unit = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};
/** 곧은 털이 눕는 방향. look.js의 flow와 같고 귀는 뺐다 */
function flow([x, y, z]) {
  const head = smooth(0.18, 0.21, z + (y - 0.25) * 0.5),
    leg = 1 - smooth(0.12, 0.17, y),
    tail = smooth(0.275, 0.3, y) * (1 - smooth(-0.17, -0.15, z)),
    blend = (a, b, t) => a.map((v, k) => mix(v, b[k], t));
  let f = blend([0, -0.35, -0.94], [0, -0.98, -0.1], leg);
  f = blend(f, unit([x, y - 0.322, z - 0.32]), head);
  return blend(f, unit([x, y - 0.305, z + 0.14]), tail);
}
