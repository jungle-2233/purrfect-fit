// 고개를 숙였을 때 늘어진 귀를 얼굴 쪽으로 모으는 각도.
// 서 있을 때는 볼이 귀를 바깥으로 밀어 벌어져 있다. 고개를 숙이면 귀 밑에 볼이 없어서, 벌어진 채로 두면 날개처럼 보인다
export const DROOP = 46;     // 고개를 다 숙였을 때 늘어진 귀가 머리에서 앞으로 도는 각도(도)
const MOST = 32, STEP = 2;   // 가장 많이 모으는 각도와 재 보는 간격(도)
const CLOSE = 0.004;         // 귀 안쪽 털이 눕는 두께(m). 머리에 이만큼 가까워지면 닿은 것으로 본다
const TOUCH = 0.04;          // 귀의 이만큼까지는 더 닿아도 된다. 넘으면 얼굴을 뚫는 것이 보인다

/**
 * @param skin 살 { pos, nor, bone, wgt }. dog.bin의 sPos, sNor, sBone, sWgt
 * @param ear 귀 관절의 번호
 * @param at 귀 관절의 자리 [x, y, z]
 * @returns 얼굴 쪽으로 모을 각도(도). 0이면 그대로 둔다
 */
export function gatherOf(skin, ear, at) {
  const { pos, nor, bone, wgt } = skin, flap = [], head = [], side = Math.sign(at[0]) || 1;
  for (let i = 0; i < pos.length / 3; i++) {
    let w = 0; for (let k = 0; k < 3; k++) if (bone[i * 4 + k] === ear) w += wgt[i * 4 + k] / 255;
    const x = pos[i * 3] - at[0], y = pos[i * 3 + 1] - at[1], z = pos[i * 3 + 2] - at[2];
    if (w > 0.9) flap.push([x, y, z]);
    else if (w < 0.1 && pos[i * 3] * side > 0) head.push([x, y, z, nor[i * 4] / 127, nor[i * 4 + 1] / 127, nor[i * 4 + 2] / 127]);
  }
  if (flap.length < 20) return 0;
  const low = [...flap].sort((a, b) => a[1] - b[1]).slice(0, Math.ceil(flap.length * 0.2)), mean = (k) => low.reduce((s, p) => s + p[k], 0) / low.length;
  const open = Math.atan2(mean(0) * side, -mean(1)) * 180 / Math.PI;   // 서 있을 때 귀가 바깥으로 벌어진 각도
  if (!(open > 0)) return 0;
  const some = thin(flap, 160), far = Math.max(...flap.map(p => Math.hypot(...p))) + 0.02, near = thin(head.filter(h => Math.hypot(h[0], h[1], h[2]) < far), 1600);
  const touching = (deg) => {
    const a = -side * deg * Math.PI / 180, b = -DROOP * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); let n = 0;
    for (const [x, y, z] of some) {
      const u = x * ca - y * sa, t = x * sa + y * ca, v = t * cb - z * sb, w = t * sb + z * cb; let best = Infinity, gap = 1;   // 옆으로 모은 다음 앞으로 돌린다(motion.js와 같은 차례)
      for (const h of near) { const dx = u - h[0], dy = v - h[1], dz = w - h[2], d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; gap = dx * h[3] + dy * h[4] + dz * h[5]; } }
      if (gap < CLOSE) n++;
    }
    return n / some.length;
  };
  const from = touching(0); let deg = Math.min(open, MOST);
  while (deg > 0 && touching(deg) > from + TOUCH) deg -= STEP;
  return Math.max(0, deg);
}
const thin = (list, most) => { const step = Math.max(1, list.length / most), out = []; for (let i = 0; i < list.length; i += step) out.push(list[Math.floor(i)]); return out; };
