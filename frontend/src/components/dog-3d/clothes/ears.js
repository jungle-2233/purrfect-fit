// 모자에 달린 귀. 넘긴 모자의 겉면에 도톰한 판을 세운다.
import { clamp, COLS, mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const AROUND = 28; // 귀의 둘레를 나눈 칸 수
const RINGS = 14; // 앞면 가운데 → 가장자리 → 뒷면 가운데로 나눈 줄 수
/** 귀의 윤곽: 둘레를 도는 각도(위 = 0) => [옆, 위]. 뿌리는 0, 끝은 1 */
const SHAPES = {
  round: (g) => [0.5 * Math.sin(g), 0.46 + 0.5 * Math.cos(g)],
  pointed: (g) => { const [x, y] = [Math.sin(g), Math.cos(g)]; return [0.46 * Math.sign(x) * Math.abs(x) ** 1.25, 0.42 + 0.58 * Math.sign(y) * Math.abs(y) ** 1.5]; },
  long: (g) => [0.27 * Math.sin(g), 0.48 + 0.52 * Math.cos(g)],
};

/**
 * @param ears { shape round | pointed | long, sizeCm 귀의 높이, wideCm 두 귀 사이, at 모자에서의 자리 0 목솔기 ~ 1 입구, color, inColor 앞면 가운데의 색, fur 털 }
 * @param spot (옆 -1~1, 자리 0~1) => 모자 겉면의 점(m)
 */
export function makeEars(body, ears, spot, fur) {
  const { shape = "round", sizeCm = 4, apart = 0.5, at = 0.72, color, inColor } = ears,
    tall = sizeCm / 100,
    fat = tall * 0.17;
  return [-1, 1].map((side) => {
    const root = spot(side * apart, at),
      ahead = unit(minus(spot(side * apart, at + 0.08), spot(side * apart, at - 0.08))),
      across = unit(minus(spot(side * apart + 0.08, at), spot(side * apart - 0.08, at))),
      up = unit(cross(ahead, across)),
      out = up[1] < 0 ? up.map((v) => -v) : up,
      lift = unit(out.map((v, k) => v + across[k] * side * 0.45)), // 바깥쪽으로 조금 벌어진다
      wide = unit(cross(ahead, lift)),
      face = unit(cross(wide, lift)),
      part = emptyPart(AROUND + 1, RINGS + 1, [0, 1]);
    for (let i = 0; i <= RINGS; i++)
      for (let j = 0; j <= AROUND; j++) {
        const g = (j / AROUND) * 2 * Math.PI,
          t = (i / RINGS) * 2 - 1, // 앞면 가운데 -1 → 가장자리 0 → 뒷면 가운데 1
          far = Math.sqrt(1 - t * t) ** 0.8,
          [x, y] = SHAPES[shape](g),
          mid = 0.46,
          high = Math.sign(t) * Math.sqrt(Math.max(0, 1 - far ** 2.6)) * fat,
          p = root.map((v, k) => v + wide[k] * x * far * tall + lift[k] * (mid + (y - mid) * far - 0.06) * tall + face[k] * high);
        part.pos.push(...p);
        part.uv.push(0.5, 0.5);
        part.edge.push(mix(0.8, 1, clamp(y * 2, 0, 1)), 9);
        const inner = inColor && t < 0 && far < 0.62;
        part.tint.push(...rgb(inner ? inColor : color), 0.5);
        const [s, c] = body.polar(...root);
        part.s.push(clamp(s, 0, body.total));
        part.c.push(c % COLS);
      }
    if (fur) part.fur = fur;
    return part;
  });
}
