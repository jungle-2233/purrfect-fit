// 옷에 닿는 털을 찾아 자르거나 눕힌다. 옷의 실제 모양과 견주므로 옷의 종류나 품종이 달라도 그대로 쓴다.
import { beardLine } from "./beard.js";
import { deep, FREE } from "./cover.js";
import { drape } from "./drape.js";
import { clamp, length3, mix, smooth } from "./grid.js";
import { cut, NEAR } from "./hair-moves.js";
import { REACH } from "./squeeze.js";

const LIT = 26; // 옷 위에 눕힌 털끝의 밝기(0~31, 31 = 그늘 없음)
const OVER = [0.004, 0.014]; // 목이나 다리의 털이 옷 가장자리를 넘어 덮는 길이(m). 털마다 이 사이에서 고른다
const SHORT = [0.012, 0.028]; // 털이 이보다 짧으면(m) 옷 위로 넘어오지 않고 옷깃 앞에서 멈춘다. 넘어오면 옷깃이 털 사이로 토막토막 비친다
const PAST = [0.002, 0.007]; // 수염보다 아래에서 옷에 걸친 턱털은 이만큼만 넘어온다
const HANG = 0.04; // 턱털에서 안쪽으로 이만큼(m) 안에 옷이 있으면 옷 위에 걸친 것이다
const DRAWN = [2, 3, 5, 6, 8]; // 화면에 털을 그릴 때 잇는 점(dog.js의 SOME). 뿌리는 뺐다
const ROOTS = [8, 204]; // 뿌리에서 어디까지 옷 밑인지(0~1)를 적는 값. 털끝까지 옷 밑이면 255다. dog.js의 under와 같다
const BESIDE = 0.12; // 옷 바로 옆에서 자란 털은 뿌리에서 이만큼을 옷 밑으로 본다

/**
 * from번째부터 to번째 앞까지의 털마다 out에 네 값(0~255)을 적는다.
 * [잘리는 정도(255 = 안 보임), 옷 위에 눕힌 털인지, 옷 가장자리에 붙어 그늘지는 정도, 옷 밑에서 자란 털이 어디까지 옷 밑인지]
 * @param laid 화면에 그릴 털의 모양(fur.pts와 같은 형식). 옷 위에 눕힌 털은 여기에 새 모양을 적는다
 * @param moves { mark, out } 움직일 때 잘리는 정도를 out에 적는 함수(hair-moves.js)
 * @param press 털마다 뿌리가 작은 옷에 눌려 들어가거나 밀려 나온 거리(-127~127)를 적는 곳(squeeze.js)
 * @param look { curl, long } 사진에서 읽은 곱슬함과 털 길이. 기본은 둘 다 1
 */
export function fitFur(body, grid, cover, fur, laid, moves, look, out, press, from, to) {
  const { meta, reach } = body.dog,
    { root, bone, wgt, pts, nor } = fur,
    K = meta.K,
    [lx, ly, lz] = meta.lo,
    [sx, sy, sz] = meta.size,
    { lo, hi } = grid,
    free = meta.bones.map((b) => FREE.test(b.name)),
    tail = meta.bones.map((b) => b.name.startsWith("tail")),
    chin = meta.bones.map((b) => /^(head|jaw|neck)/.test(b.name)),
    beard = beardLine(body), // 수염이 끝나는 높이
    P = new Float64Array(K * 3), // 털의 점들
    N = [0, 0, 0];
  let where = 0; // 옷을 만난 자리(점 번호)
  /** 뿌리부터 따라가며 처음 만나는 옷. 0 = 안 만남, 1 = 안에서 밖으로, -1 = 밖에서 안으로 */
  function meet() {
    let ax = P[0],
      ay = P[1],
      az = P[2];
    for (let k = 1; k < K; k++) {
      const bx = P[k * 3],
        by = P[k * 3 + 1],
        bz = P[k * 3 + 2],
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
  function drawn(keep) {
    let ax = P[0],
      ay = P[1],
      az = P[2];
    for (let n = 0; n < DRAWN.length; n++) {
      const point = DRAWN[n],
        u = (point / 8) * (K - 1) * keep,
        k = Math.min(K - 2, u | 0),
        o = k * 3,
        ex = mix(P[o], P[o + 3], u - k),
        ey = mix(P[o + 1], P[o + 4], u - k),
        ez = mix(P[o + 2], P[o + 5], u - k),
        steps = Math.max(1, Math.ceil(length3(ex - ax, ey - ay, ez - az) / 0.006)),
        fx = ax,
        fy = ay,
        fz = az;
      for (let q = 1; q <= steps; q++) {
        const bx = mix(fx, ex, q / steps),
          by = mix(fy, ey, q / steps),
          bz = mix(fz, ez, q / steps);
        if (grid.cross(ax, ay, az, bx, by, bz) >= 0) {
          const before = n ? DRAWN[n - 1] : 0;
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
    for (let n = 0; n < 3 && out[b] < 255; n++) {
      const keep = 1 - out[b] / 255,
        reach = drawn(keep);
      if (reach >= keep) return;
      out[b] = cut(Math.min(reach, keep * 0.9));
    }
  }
  /** 눕힌 모양을 화면에 그릴 자료에 적는다. 다른 털에 가려져 있던 털끝이 옷 위로 나왔으므로 그늘도 걷는다 */
  function write(i, p, len) {
    const at = (k, a) => clamp(Math.round(((P[k * 3 + a] - p[a]) / len + 1) * 255), 0, 511);
    for (let k = 0; k < K; k++) {
      const light = Math.max(fur.pts[i * K + k] >>> 27, Math.round((LIT * k) / (K - 1)));
      laid[i * K + k] = (at(k, 0) | (at(k, 1) << 9) | (at(k, 2) << 18) | (light << 27)) >>> 0;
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
    const around = len + (body.pushHair ? REACH * body.scale : 0);
    if (
      p[0] < lo[0] - around ||
      p[0] > hi[0] + around ||
      p[1] < lo[1] - around ||
      p[1] > hi[1] + around ||
      p[2] < lo[2] - around ||
      p[2] > hi[2] + around
    )
      continue;
    const w0 = wgt[b],
      w1 = wgt[b + 1],
      nl = length3(nor[b], nor[b + 1], nor[b + 2]) || 1;
    for (let k = 0; k < 3; k++) N[k] = (nor[b + k] / nl) * len;
    for (let k = 0; k < K; k++) {
      const v = pts[i * K + k];
      P[k * 3] = ((v & 511) / 255 - 1) * len;
      P[k * 3 + 1] = (((v >> 9) & 511) / 255 - 1) * len;
      P[k * 3 + 2] = (((v >> 18) & 511) / 255 - 1) * len;
    }
    if (look.curl < 1) straighten(P, K, at, N, len, look.curl);
    if (body.pushHair) {
      const n = N.map((v) => v / len);
      press[i] = body.pushHair(p, P, n, bone, wgt, b);
    }
    /** 뼈의 무게 가운데 한 무리의 몫(0~255) */
    const weightOf = (group) =>
      (group[bone[b]] ? w0 : 0) + (group[bone[b + 1]] ? w1 : 0) + (group[bone[b + 2]] ? 255 - w0 - w1 : 0);
    const loose = weightOf(free) > 127,
      skin = loose ? null : cover.at(p[0], p[1], p[2]),
      covered = skin !== null && skin.covered > 0.5;
    const hidden = covered && (skin.gap < 0 || deep(skin.rim, skin.gap));
    if (hidden) {
      out[b] = out[b + 3] = 255;
      if (skin.rim > NEAR * body.scale) {
        moves.out.fill(255, b, b + 3);
        continue;
      }
    }
    for (let k = 0; k < K; k++) for (let a = 0; a < 3; a++) P[k * 3 + a] += p[a];
    // 옷 밖의 꼬리털은 흔들릴 때마다 셰이더가 등 위로 밀어낸다(back.js)
    if (!covered && weightOf(tail) > 76 && meet() <= 0) {
      moves.out.fill(0, b, b + 4);
      continue;
    }
    const most = !hidden && !covered && weightOf(chin) > 127 ? beardless(i, len) : 0;
    if (!hidden) stand(i, p, len, skin, covered, loose, most);
    // 헐렁한 옷 밑에서 보이던 털은 가장자리에서 멀어도 본다
    moves.mark(b, P, N, len, out[b], moves.out, covered && !hidden ? 0 : skin?.rim);
    for (let k = 0; k < 3; k++) moves.out[b + k] = Math.max(moves.out[b + k], most);
    // 부푼 살을 따라 굽힌 모양. 서 있을 때 가려진 털도 움직이면 보일 수 있다
    if (press[i] && !out[b + 1] && Math.min(out[b], moves.out[b], moves.out[b + 1], moves.out[b + 2]) < 255) {
      write(i, p, len);
      out[b + 1] = 255;
    }
  }
  /**
   * 턱과 목이 만나는 곳의 털은 가슴털 위에 묻혀 있다가, 옷이 가슴을 덮으면 수염 밑으로 성기게 삐져나온다.
   * 옷 위에 걸친 뒤로는 수염이 끝나는 높이까지만 남긴다. 잘리는 정도(0~255)
   */
  function beardless(i, len) {
    const pick = ((i * 5153) % 89) / 89,
      end = beard - pick * 0.006 * body.scale,
      e = (K - 1) * 3;
    if (P[e + 1] > end) return 0;
    let on = 1; // 옷 위로 나온 첫 점
    while (on < K && !above(on)) on++;
    if (on === K) return 0;
    let last = on - 1 + (mix(...PAST, pick) * body.scale * (K - 1)) / len;
    while (last < K - 1 && P[Math.ceil(last) * 3 + 1] > end) last++;
    return last < K - 1 ? cut(last / (K - 1)) : 0;
  }
  /** 털의 k번째 점 바로 안쪽이 옷인지 */
  function above(k) {
    const at = [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]],
      [s, c, r] = body.polar(...at);
    return grid.cross(...at, ...body.place(s, c, Math.max(0, r - HANG * body.scale))) >= 0;
  }
  /** 서 있을 때 옷에 닿는 털을 자르거나 눕힌다. most = 적어도 이만큼은 자른다(0~255) */
  function stand(i, p, len, skin, covered, loose, most) {
    const b = i * 4,
      side = meet();
    if (covered) {
      // 옷 밑에서 자란 털: 옷에 닿기 조금 전에 자른다
      if (side) out[b] = cut(where / (K - 1) - 0.003 / len);
      const e = (K - 1) * 3;
      if (side || roofed(P[e], P[e + 1], P[e + 2], N, len)) out[b + 3] = 255;
      else if (above(K - 1))
        out[b] = out[b + 3] = 255; // 모자와 몸판 사이로 빠져나와 옷 위에 놓인 털
      else {
        // 가장자리 밖으로 빠져나온 털은 옷 밑에 있는 뿌리 쪽만 적어 둔다
        let k = K - 2;
        while (k > 0 && !roofed(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], N, len)) k--;
        out[b + 3] = Math.round(mix(ROOTS[0], ROOTS[1], k / (K - 1)));
      }
      trim(b);
      return;
    }
    // 옷 밖에서 자란 털: 옷 속으로 들어가면 옷 위에 눕힌다. 못 눕힌 곳부터는 자른다
    if (side < 0) {
      const pick = ((i * 7919) % 97) / 97, // 털마다 조금씩 다른 값(0~1)
        // 머리와 꼬리의 긴 털은 끝까지 눕히고, 몸의 털은 가장자리만 살짝 덮는다. 길게 덮으면 고개를 숙일 때 옷 위로 선다
        over = loose
          ? K
          : ((mix(...OVER, pick) * body.scale * (K - 1)) / len) * smooth(...SHORT, len / body.scale),
        last = Math.min(where + over, drape(P, K, grid, pick));
      write(i, p, len);
      out[b + 1] = 255;
      if (last < K - 1) out[b] = cut(last / (K - 1));
    } else if (side) out[b] = cut(where / (K - 1));
    out[b] = Math.max(out[b], most);
    trim(b);
    if (skin) out[b + 2] = Math.round(255 * (1 - smooth(0, 0.022, skin.rim)));
    if (skin && skin.rim < 0.022) out[b + 3] = Math.round(mix(ROOTS[0], ROOTS[1], BESIDE)); // 움직이면 뿌리가 옷 밑으로 들어갈 수 있다
  }
}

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
