// 미용 코드가 함께 쓰는 작은 계산들
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
/** a에서 b로 가는 동안 0에서 1로 부드럽게 */
export const ease = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1e-9;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** 작은 쪽에서 q(0~1)번째 값 */
export const rank = (list, q) => {
  const sorted = Float64Array.from(list).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0;
};
/** [[자리, 값], ...]을 부드럽게 이은 값 */
export function follow(list, t) {
  let i = 0;
  while (i < list.length - 2 && t > list[i + 1][0]) i++;
  return mix(list[i][1], list[i + 1][1], ease(list[i][0], list[i + 1][0], t));
}
