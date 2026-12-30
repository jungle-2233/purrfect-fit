// 신발의 겉면. 바닥에서 신발 목까지 몇 군데의 단면을 적으면 사이를 부드럽게 잇는다.
import { mix } from "../headwear/head.js";

const wave = (v, n) => Math.sign(v) * Math.abs(v) ** (2 / n);

/** 값 넷을 지나는 부드러운 선 */
function through(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/**
 * @param foot measureFeet의 한 발
 * @param rings 단면들. front·back = 앞뒤의 높이(발 길이의 배수), toe·heel = 앞뒤로 나온 정도(0 = 다리, 1 = 발끝), wide = 옆으로 나온 정도(0 = 다리, 1 = 발), n = 네모난 정도(2 = 타원), out = 더 부푼 정도(발 길이의 배수)
 * @param snug 다리와 신발 목 사이의 틈(m)
 * @returns at(둘레 0~1, 높이 0~1) => 점. 둘레 0 = 앞, 0.25 = 왼쪽(+x), 0.5 = 뒤
 */
export function lastOf(foot, rings, snug) {
  const last = rings.length - 1,
    full = rings.map((r) => ({ toe: 0, heel: 0, wide: 0, n: 2, out: 0, ...r, back: r.back ?? r.front }));
  const ring = (t) => {
    const s = Math.min(last - 1e-6, Math.max(0, t * last)),
      j = Math.floor(s),
      k = s - j,
      pick = (i) => full[Math.min(last, Math.max(0, i))],
      out = {};
    for (const name in full[0]) out[name] = through(pick(j - 1)[name], pick(j)[name], pick(j + 1)[name], pick(j + 2)[name], k);
    return out;
  };
  const cuff = foot.leg(((full[last].front + full[last].back) / 2) * foot.long);
  return (u, t) => {
    const r = ring(t),
      a = u * 2 * Math.PI,
      c = wave(Math.cos(a), r.n),
      s = wave(Math.sin(a), r.n),
      y = mix(r.back, r.front, (1 + c) / 2) * foot.long,
      leg = foot.leg(Math.max(y, foot.long * 0.75)), // 낮은 곳의 다리 굵기는 발이라서 발목 위의 값을 쓴다
      out = r.out * foot.long,
      center = mix(leg.z, (foot.toe + foot.heel) / 2, Math.min(1, Math.max(0, (r.toe + r.heel) / 2))),
      ahead = mix(Math.max(leg.z + leg.rz, cuff.z) + snug, foot.toe, r.toe) + out,
      behind = mix(leg.z - leg.rz - snug, foot.heel, r.heel) - out,
      half = mix(leg.rx + snug, foot.wide, r.wide) + out;
    return [mix(leg.x, foot.x, Math.min(1, r.wide)) + s * half, y, c > 0 ? center + (ahead - center) * c : center + (center - behind) * c];
  };
}
