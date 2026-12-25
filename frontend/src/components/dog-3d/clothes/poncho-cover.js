// 판초가 몸의 어디를 덮는지 적은 표. 형식은 tube-cover.js와 같다.
import { COLS } from "./grid.js";
import { AROUND, dist, lerp } from "./poncho-cut.js";

const CR = 200; // 앞뒤 방향 칸 수

/**
 * @param F 늘어뜨린 천의 점
 * @param span 표가 다루는 앞뒤 자리 low~high와 목솔기 neck
 * @param ring 목 부분 옷의 자리를 돌려주는 함수
 */
export function coverPoncho(body, F, span, ring) {
  const rows = F.length;
  const { low, neck, high } = span,
    r = new Float32Array(CR * COLS),
    edge = new Float32Array(CR * COLS).fill(-1),
    mark = (p, e) => {
      const [s, c, d] = body.polar(...p),
        i = Math.round(((s - low) / (high - low)) * (CR - 1));
      if (i < 0 || i >= CR) return;
      const q = i * COLS + (Math.round(c) % COLS);
      if (edge[q] < 0 || d < r[q]) r[q] = d;
      edge[q] = Math.max(edge[q], e);
    };
  for (let i = 0; i < rows - 1; i++)
    for (let j = 0; j < AROUND * 2; j++) {
      const j1 = (j + 1) % (AROUND * 2),
        hem = dist(F[rows - 1][j], F[rows - 2][j]);
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++)
          mark(
            lerp(lerp(F[i][j], F[i][j1], b / 3), lerp(F[i + 1][j], F[i + 1][j1], b / 3), a / 3),
            (rows - 1 - i - a / 3) * hem,
          );
    }
  for (let k = 0; k <= 40; k++)
    for (let c = 0; c < COLS; c++) {
      const s = neck + ((high - neck) * k) / 40;
      mark(ring(s, c), high - s + 0.0005);
    }
  return { rows: CR, r, edge, low, high };
}
