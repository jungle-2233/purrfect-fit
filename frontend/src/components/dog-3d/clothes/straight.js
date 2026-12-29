// 사진에서 읽은 털이 곧으면 곱슬을 펴서 본다. 펴고 나면 털이 닿는 자리가 달라져 옷과 견주는 결과도 달라진다.
import { mix, smooth } from "./grid.js";

/** 곱슬을 편 털의 자리. dog.js의 셰이더(LOOK)와 같은 계산이다. 하나를 고치면 다른 하나도 고친다. */
export function straighten(P, K, at, N, len, curl) {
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
