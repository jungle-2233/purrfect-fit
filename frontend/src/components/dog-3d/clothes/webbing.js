// 끈의 웨빙: 가로로 오톨도톨한 골이 있고 옆이 도톰한 띠
import { clamp, mix } from "./grid.js";
import { dye, WOVEN } from "./solid.js";
import { emptyPart } from "./trims.js";

export const RIB = 0.0013; // 웨빙을 가로지르는 골 하나의 폭(m)
const YARNS = 9; // 웨빙의 폭에 나란한 날실
const THICK = 0.0013; // 웨빙의 두께(m)

/** 웨빙 한 장. layer = 몇 번째 겹인지, tail = 접혀 끝난 쪽(±1), rib = 골 하나의 폭(m), print 끈에 찍힌 무늬 { rows 무늬 그림에서 끈의 양옆이 놓이는 높이(위 0 ~ 아래 1), widths 그림의 가로가 끈 폭의 몇 배인지 } */
export function webbing(spot, bind, a, b, w, color, { layer, tail = 0, sewn, from, to, rib: pitch = RIB, print }) {
  const rows = Math.max(4, Math.round((b - a) / pitch)) * 2,
    part = emptyPart(YARNS * 2 + 5, rows + 1, WOVEN, { open: true, flip: true, layer }),
    tint = print ? [0, 0, 0, 0] : dye(color);
  for (let i = 0; i <= rows; i++) {
    const u = mix(a, b, i / rows),
      rib = i % 2,
      last = tail && (tail > 0 ? b - u : u - a) < RIB * 0.9, // 접힌 겹의 끝은 두께가 보인다
      stitched = sewn && Math.min(u - from, to - u) < 0.0045 && Math.min(u - from, to - u) > 0.0018;
    for (let j = 0; j < part.cols; j++) {
      const edge = j === 0 || j === part.cols - 1,
        k = clamp((j - 2) / (YARNS * 2), 0, 1),
        yarn = (j - 2) % 2 && !(j < 2 || j > part.cols - 3),
        v = (k - 0.5) * w + (j < 2 ? -0.00015 : j > part.cols - 3 ? 0.00015 : 0),
        weave = rib === (((j - 2) >> 1) & 1) ? 1 : 0.35, // 날실이 번갈아 위로 나온다
        top = THICK * (0.72 + 0.28 * (yarn ? weave : 0)) - (stitched ? 0.0004 : 0),
        n = layer * THICK * 1.05 + (edge || last ? 0.0001 : top);
      part.pos.push(...spot(u, v, n));
      part.uv.push(...(print ? [u / (w * print.widths), 1 - mix(...print.rows, k)] : [0, 0]));
      part.edge.push((edge ? 0.55 : yarn ? mix(0.8, 1.05, weave) : 0.7) * (stitched ? 0.8 : 1) * (last ? 0.7 : 1), 9);
      part.tint.push(...tint);
      bind(part, part.pos.slice(-3));
    }
  }
  // 끝에서 조금 들어온 자리를 박는다
  const line = (row) => [
      [row, 3],
      [row, part.cols - 4],
    ],
    inset = Math.min(4, rows / 3);
  part.sewn = tail ? [line(tail > 0 ? rows - inset : inset)] : sewn ? [...(a === from ? [line(inset)] : []), ...(b === to ? [line(rows - inset)] : [])] : [];
  return part;
}
