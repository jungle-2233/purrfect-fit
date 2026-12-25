// 옷에 덮인 털과 살을 찾는다.
import { clamp, COLS } from "./grid.js";

/** from번째부터 to번째 앞까지의 털마다 out에 0~255를 적는다. 255 = 옷에 덮여 안 보임, 그 사이 = 옷에 닿는 데까지 짧게. */
export function hideFur(body, cover, fur, out, from, to) {
  const { meta, reach } = body.dog,
    K = meta.K,
    [lx, ly, lz] = meta.lo,
    [sx, sy, sz] = meta.size,
    { r: cr, edge: ce, rows, low, high, sleeves } = cover,
    free = meta.bones.map((b) => /^(head|jaw|ear|tail|shin|hmeta|hpaw|fmeta|fpaw)/.test(b.name)),
    span = (rows - 1) / (high - low),
    hit = [0, 0];
  const look = (s, c) => {
    const u = (s - low) * span;
    if (u < 0 || u > rows - 1) return false;
    const i = Math.min(rows - 2, u | 0),
      b = u - i,
      j = (c | 0) % COLS,
      d = c - (c | 0),
      j1 = (j + 1) % COLS,
      p = i * COLS,
      q = p + COLS,
      w0 = (1 - b) * (1 - d),
      w1 = (1 - b) * d,
      w2 = b * (1 - d),
      w3 = b * d;
    hit[0] = cr[p + j] * w0 + cr[p + j1] * w1 + cr[q + j] * w2 + cr[q + j1] * w3;
    hit[1] = ce[p + j] * w0 + ce[p + j1] * w1 + ce[q + j] * w2 + ce[q + j1] * w3;
    return true;
  };
  const { root, bone, wgt, pts } = fur,
    legLow = body.at([0, 0.02, 0])[1],
    legHigh = body.at([0, 0.22, 0])[1],
    legBack = body.at([0, 0.1, 0.005])[2];
  function inSleeve(i, b) {
    // 소매 속 털
    const p = body.at([
      (root[b] / 65535) * sx + lx,
      (root[b + 1] / 65535) * sy + ly,
      (root[b + 2] / 65535) * sz + lz,
    ]);
    if (p[1] < legLow || p[1] > legHigh || p[2] < legBack) return -1;
    const len = (root[b + 3] / 65535) * reach * body.scale;
    for (const covers of sleeves) {
      const h = covers(...p);
      if (h && h[2] > 0.003 && h[0] < h[1] + 0.001) return 255;
    }
    let keep = 1;
    for (let k = K - 1; k > 0; k--) {
      const v = pts[i * K + k],
        x = p[0] + ((v & 511) / 255 - 1) * len,
        y = p[1] + (((v >> 9) & 511) / 255 - 1) * len,
        z = p[2] + (((v >> 18) & 511) / 255 - 1) * len;
      for (const covers of sleeves) {
        const h = covers(x, y, z);
        if (h && h[0] < h[1] + 0.008) keep = (k - 0.65) / (K - 1);
      }
    }
    return keep < 1 ? Math.round(255 * (1 - clamp(keep, 0.2, 1))) : -1;
  }
  for (let i = from; i < to; i++) {
    out[i] = 0;
    const b = i * 4,
      w0 = wgt[b],
      w1 = wgt[b + 1];
    if (sleeves.length) {
      const h = inSleeve(i, b);
      if (h > 0) {
        out[i] = h;
        continue;
      }
    }
    if (
      (free[bone[b]] ? w0 : 0) + (free[bone[b + 1]] ? w1 : 0) + (free[bone[b + 2]] ? 255 - w0 - w1 : 0) >
      140
    )
      continue;
    const p = body.at([
        (root[b] / 65535) * sx + lx,
        (root[b + 1] / 65535) * sy + ly,
        (root[b + 2] / 65535) * sz + lz,
      ]),
      len = (root[b + 3] / 65535) * reach * body.scale;
    let [s, c, r] = body.polar(p[0], p[1], p[2]);
    const under = look(s, c) && hit[1] > 0.0035 && r < hit[0] + 0.001 && r > hit[0] - 0.05 * body.scale;
    if (under && hit[0] - r < Math.max(0.012, len * 0.8)) {
      out[i] = 255;
      continue;
    }
    if (under) {
      // 헐렁하게 떠 있는 자리: 옷을 뚫는 끝만 자른다
      let k = 1;
      for (; k < K; k++) {
        const v = pts[i * K + k];
        [s, c, r] = body.polar(
          p[0] + ((v & 511) / 255 - 1) * len,
          p[1] + (((v >> 9) & 511) / 255 - 1) * len,
          p[2] + (((v >> 18) & 511) / 255 - 1) * len,
        );
        if (look(s, c) && r > hit[0] - 0.002) break;
      }
      if (k < K) out[i] = Math.round(255 * (1 - clamp((k - 1) / (K - 1), 0.1, 1)));
      continue;
    }
    if (s < low - len || s > high + len) continue;
    let keep = 1;
    for (let k = K - 1; k > 0; k--) {
      const v = pts[i * K + k];
      [s, c, r] = body.polar(
        p[0] + ((v & 511) / 255 - 1) * len,
        p[1] + (((v >> 9) & 511) / 255 - 1) * len,
        p[2] + (((v >> 18) & 511) / 255 - 1) * len,
      );
      if (look(s, c) && hit[1] > 0 && r < hit[0] + 0.008 && r > hit[0] - 0.05 * body.scale)
        keep = (k - 0.65) / (K - 1);
    }
    if (keep < 1) out[i] = Math.round(255 * (1 - clamp(keep, 0.2, 1)));
  }
}

/** 옷에 딱 덮인 살은 그리지 않는다. 몸을 굽힐 때 살이 옷을 뚫고 나오는 것을 막는다. 덮이면 1 */
export function hideSkin(body, cover) {
  const { pos } = body,
    out = new Uint8Array(pos.length / 3),
    { r: cr, edge: ce, rows, low, high } = cover,
    legY = body.at([0, 0.15, 0])[1];
  for (let i = 0; i < out.length; i++) {
    const o = i * 3;
    if (pos[o + 1] < legY) continue;
    const [s, c, r] = body.polar(pos[o], pos[o + 1], pos[o + 2]),
      k = Math.round(((s - low) / (high - low)) * (rows - 1));
    if (k < 0 || k >= rows) continue;
    const q = k * COLS + (Math.round(c) % COLS);
    if (ce[q] > 0.012 && r < cr[q] + 0.001 && cr[q] - r < 0.02) out[i] = 1;
  }
  return out;
}
