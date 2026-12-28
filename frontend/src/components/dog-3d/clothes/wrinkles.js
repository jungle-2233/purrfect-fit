// 옷의 주름: 앞다리 구멍에서 퍼지는 당김 주름, 솔기 가까이의 잔주름, 옆구리의 얕은 굽이
import { clamp, smooth } from "./grid.js";

/** 등은 둥글고 골은 좁은 물결(-1~1). u가 1 늘 때마다 되풀이된다 */
const ripple = (u) => Math.abs(Math.sin(u * Math.PI)) * 2 - 1;
/** 천천히 변하는 값(-1~1). 주름이 자로 잰 듯 고르지 않게 한다 */
const uneven = (x, y) => (Math.sin(x * 1.7 + Math.sin(y * 2.3) * 1.3) + Math.sin(y * 1.9 + x * 0.8 + 2)) / 2;

/**
 * 옷감이 두꺼울수록 주름이 굵고 높다. 길이는 모두 m이고 강아지 크기로 나눈 값이다.
 * @param half 등 가운데에서 배 가운데까지의 거리, y = 목솔기에서 뒤로 잰 거리
 * @param hem 목이나 밑단까지의 거리, hole = 앞다리 구멍까지의 거리, angle = 구멍 가운데에서 본 방향
 * @param side 0 = 등 가운데, 배 가운데는 양쪽에서 1과 -1로 만난다
 * @param loose 남아서 처지는 천의 길이
 * @param tight 옷이 작아 조이는 정도(0~1). 조일수록 구멍에서 뻗는 당김 주름이 길고 깊어진다
 * @param thick 천 두께
 * @returns 옷 겉면이 올라오는 높이(m)
 */
export function wrinkle({ half, y, hem, hole, angle, side, loose, tight }, thick) {
  const soft = smooth(0.002, 0.006, thick), // 0 = 얇은 니트, 1 = 솜을 넣은 옷
    high = 0.0008 + thick * 0.26,
    low = Math.abs(side),
    // 배 가운데에서 왼쪽과 오른쪽의 값이 같아야 가슴 앞에 금이 가지 않는다
    x = (Math.sin(Math.PI * side) * half) / Math.PI,
    sag = ((1 - Math.cos(Math.PI * low)) * half) / Math.PI, // 등에서 0, 배 가운데로 갈수록 는다
    drift = uneven(x / 0.03, y / 0.03);
  const pull =
    smooth(0, 0.007, hole) *
    Math.exp(-hole / (0.022 + 0.01 * soft + 0.035 * tight)) *
    ripple((angle * (9 - 3 * soft)) / Math.PI + drift * 0.55 + hole * 14) *
    (0.65 + 0.35 * uneven(angle * 2, 1)) *
    (1 + (1.6 - 0.8 * soft) * tight);
  const pucker = soft * Math.exp(-hem / 0.009) * ripple((low * half) / 0.019 + drift * 0.4) * 0.55;
  const bend =
    smooth(0.22, 0.45, low) *
    smooth(0, 0.03, Math.min(hem, hole)) *
    (0.4 + clamp(loose / 0.006, 0, 1) * 0.9) *
    ripple((y - sag * 0.55) / (0.036 + 0.014 * soft) + drift * 0.5) *
    (0.5 + 0.5 * uneven(x / 0.05, y / 0.07 + 3)) *
    (1 - tight);
  // 몸을 꽉 두른 천이 말려 올라가며 허리와 옆구리에 지는 가로 주름
  const roll =
    tight *
    (1 - 0.45 * soft) *
    smooth(0, 0.02, Math.min(hem, hole)) *
    smooth(0.1, 0.35, low) *
    ripple(y / 0.021 + uneven(x / 0.045, y / 0.05) * 0.7) *
    (0.45 + 0.55 * uneven(x / 0.04 + 5, y / 0.03));
  return high * (pull + pucker + bend + roll);
}
