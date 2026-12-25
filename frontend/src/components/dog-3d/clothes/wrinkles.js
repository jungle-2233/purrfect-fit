// 옷의 주름: 앞다리 구멍에서 퍼지는 당김 주름, 솔기 가까이의 잔주름, 옆구리의 얕은 굽이
import { clamp, smooth } from "./grid.js";

/** 등은 둥글고 골은 좁은 물결(-1~1). u가 1 늘 때마다 되풀이된다 */
const ripple = (u) => Math.abs(Math.sin(u * Math.PI)) * 2 - 1;
/** 천천히 변하는 값(-1~1). 주름이 자로 잰 듯 고르지 않게 한다 */
const uneven = (x, y) => (Math.sin(x * 1.7 + Math.sin(y * 2.3) * 1.3) + Math.sin(y * 1.9 + x * 0.8 + 2)) / 2;

/**
 * 옷감이 두꺼울수록 주름이 굵고 높다. 길이는 모두 m이고 강아지 크기로 나눈 값이다.
 * @param x 등 가운데에서 둘레를 따라 옆으로 잰 거리, y = 목솔기에서 뒤로 잰 거리
 * @param hem 목이나 밑단까지의 거리, hole = 앞다리 구멍까지의 거리, angle = 구멍 가운데에서 본 방향
 * @param side 0 = 등 가운데, 1 = 배 가운데
 * @param loose 남아서 처지는 천의 길이
 * @param thick 천 두께
 * @returns 옷 겉면이 올라오는 높이(m)
 */
export function wrinkle({ x, y, hem, hole, angle, side, loose }, thick) {
  const soft = smooth(0.002, 0.006, thick), // 0 = 얇은 니트, 1 = 솜을 넣은 옷
    high = 0.0008 + thick * 0.26,
    drift = uneven(x / 0.03, y / 0.03);
  const pull =
    smooth(0, 0.007, hole) *
    Math.exp(-hole / (0.022 + 0.01 * soft)) *
    ripple((angle * (9 - 3 * soft)) / Math.PI + drift * 0.55 + hole * 14) *
    (0.65 + 0.35 * uneven(angle * 2, 1));
  const pucker = soft * Math.exp(-hem / 0.009) * ripple(x / 0.019 + drift * 0.4) * 0.55;
  const bend =
    smooth(0.22, 0.45, side) *
    smooth(0, 0.03, Math.min(hem, hole)) *
    (0.4 + clamp(loose / 0.006, 0, 1) * 0.9) *
    ripple((y + x * 0.55) / (0.036 + 0.014 * soft) + drift * 0.5) *
    (0.5 + 0.5 * uneven(x / 0.05, y / 0.07 + 3));
  return high * (pull + pucker + bend);
}
