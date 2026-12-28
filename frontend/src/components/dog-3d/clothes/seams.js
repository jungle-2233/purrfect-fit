// 몸판에서 박음질이 지나는 길: 목과 밑단을 접어 박은 줄, 시보리를 이은 줄, 솜을 누빈 줄. 길은 [줄, 칸]의 목록이다(stitches.js).
import { COLS } from "./grid.js";
import { quiltPaths } from "./relief.js";
import { sideBySide } from "./stitches.js";

const FOLD = 0.0075; // 접어 박은 밑단의 폭(m)
const BESIDE = 0.002; // 이은 솔기에서 떨어진 거리(m)
const TWIN = 0.003; // 두 줄로 박을 때 줄 사이(m)
const CLEAR = 0.012; // 누빈 줄은 밑단에 이만큼 가까워지면 끝난다(m)

/**
 * @param lanes 조각의 칸마다 몸판의 칸 { c }, rows = 몸판의 줄 수, long = 몸판의 칸마다의 길이(m), breaks = 옷감이 갈라지는 조각의 칸(옆솔기)
 * @param from 조각의 첫 줄, to = 끝 줄, folded = 목과 밑단을 접어 박는지 { neck, hem }. 접지 않으면 시보리를 이은 솔기 옆을 박는다
 * @param flat (몸판의 줄, 조각의 칸) => 옷본의 자리(m), look = stitchOf의 결과
 */
export function bodySeams({ lanes, rows, long, breaks, from, to, folded, flat, relief, look }) {
  if (!look) return [];
  const each = lanes.map(({ c }) => (rows - 1) / long[c % COLS]), // 칸마다 1m에 들어가는 줄 수
    side = (edge, way, wide) =>
      sideBySide(
        lanes.map((_, j) => [edge - from + way * wide * each[j], j]),
        look.lines,
        (j) => -way * TWIN * each[j],
      ),
    quilts = quiltPaths(relief, {
      rows: to - from + 1,
      cols: lanes.length,
      at: (i, j) => flat(i + from, j),
      keep: (row, j) => Math.min(row + from, rows - 1 - from - row) > CLEAR * each[j],
    });
  return [
    ...side(from, 1, folded.neck ? FOLD : BESIDE),
    ...side(to, -1, folded.hem ? FOLD : BESIDE),
    ...quilts.map((path) => path.flatMap((at, j) => (breaks.includes(j) ? [null, at] : [at]))),
  ];
}
