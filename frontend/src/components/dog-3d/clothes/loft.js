// 강아지 털이 서 있는 높이를 잰다. 옷을 이만큼 띄워 입힌다.
import { blur, clamp, COLS, fill, length3 } from "./grid.js";

/**
 * 몸통 털이 피부에서 얼마나 높이 서 있는지 격자에 적는다(m). 긴 털은 누워서 길이만큼 부풀지 않으므로 뿌리에서 가까운 부분만 잰다.
 */
export function measureLoft(dog, { away, at, polar, read, R, rows, legY, scale, total }) {
  const { meta, reach, fur } = dog,
    { root, bone, wgt, pts } = fur,
    { K, lo, size } = meta,
    cells = rows * COLS,
    high = new Float32Array(cells),
    weight = new Float32Array(cells);
  for (let i = 0; i < Math.min(root.length / 4, 40000); i++) {
    const o = i * 4,
      w0 = wgt[o],
      w1 = wgt[o + 1],
      off = (away[bone[o]] ? w0 : 0) + (away[bone[o + 1]] ? w1 : 0) + (away[bone[o + 2]] ? 255 - w0 - w1 : 0),
      from = [0, 1, 2].map((k) => (root[o + k] / 65535) * size[k] + lo[k]);
    if (off > 127 || from[1] < legY) continue;
    const p = at(from),
      len = (root[o + 3] / 65535) * reach * scale;
    let px = 0,
      py = 0,
      pz = 0,
      far = 0;
    for (let k = 1; k < K; k++) {
      const v = pts[i * K + k],
        x = ((v & 511) / 255 - 1) * len,
        y = (((v >> 9) & 511) / 255 - 1) * len,
        z = (((v >> 18) & 511) / 255 - 1) * len;
      far += length3(x - px, y - py, z - pz);
      if (far > 0.035 * scale) break;
      px = x;
      py = y;
      pz = z;
      const spot = polar(p[0] + x, p[1] + y, p[2] + z),
        s = spot[0],
        c = spot[1],
        h = spot[2] - read(R, s, c);
      if (h <= 0 || h > 0.06 * scale) continue;
      const e = Math.round(clamp((s / total) * (rows - 1), 0, rows - 1)) * COLS + (Math.round(c) % COLS);
      high[e] += h ** 4; // 높이 선 털일수록 크게 쳐서 겉면의 높이를 얻는다
      weight[e] += h ** 3;
    }
  }
  const seen = weight.map((w) => (w > 0 ? 1 : 0)),
    [loft] = fill([high.map((v, e) => (weight[e] ? v / weight[e] : 0))], seen, rows, COLS);
  return blur(loft, rows, COLS, 3, 3).map((v) => Math.min(v, 0.04 * scale));
}

/** 앞다리 털이 다리에서 옆으로 얼마나 서 있는지(m) */
export function measureLegLoft(dog, scale) {
  const { meta, reach, fur } = dog,
    { K, lo, size } = meta,
    fore = meta.bones.map((b) => /^fore/.test(b.name));
  let sum = 0,
    n = 0;
  for (let i = 0; i < Math.min(fur.root.length / 4, 40000); i++) {
    const o = i * 4,
      y = (fur.root[o + 1] / 65535) * size[1] + lo[1];
    if (!fore[fur.bone[o]] || y < 0.05 || y > 0.13) continue;
    const l = Math.hypot(fur.nor[o], fur.nor[o + 2]) || 1,
      len = (fur.root[o + 3] / 65535) * reach * scale;
    let high = 0;
    for (let k = 1; k < K; k++) {
      const v = fur.pts[i * K + k],
        x = ((v & 511) / 255 - 1) * len,
        z = (((v >> 18) & 511) / 255 - 1) * len;
      high = Math.max(high, (x * fur.nor[o] + z * fur.nor[o + 2]) / l);
    }
    sum += Math.min(high, 0.03 * scale);
    n++;
  }
  return n ? sum / n : 0.004 * scale;
}
