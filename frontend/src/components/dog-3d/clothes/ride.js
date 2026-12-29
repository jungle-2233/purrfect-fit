// 몸판에 얹힌 부품(모자의 바닥)이 움직일 때도 몸판을 그대로 따라가게 한다.
// 다른 부품처럼 둘레의 점 몇 개를 어림해 따라가면, 핥으려고 숙일 때 몸판이 1mm쯤 뚫고 올라와 안감 위에 점으로 보인다.
import { smooth } from "./grid.js";
import { nearest } from "./nearest.js";
import { cross, minus, unit } from "./surface.js";

const LYING = [0.004, 0.012]; // 몸판에서 이만큼까지 뜬 점은 그대로 따라가고, 뒤의 값보다 높은 점은 따라가지 않는다(m)

const FLAT = 1e-7; // 이보다 좁은 삼각형은 방향을 믿을 수 없다(m²)

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const read = (pos, v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];

/** 점 p가 삼각형의 어디 위에 얼마나 떠 있는지. [세 꼭짓점의 몫, 뜬 높이(m)]. 모자 밑에서 접혀 넓이가 없는 삼각형은 null */
function above(p, [a, b, c]) {
  const [u, w, q] = [minus(b, a), minus(c, a), minus(p, a)],
    out = unit(cross(u, w)),
    [uu, uw, ww, qu, qw] = [dot(u, u), dot(u, w), dot(w, w), dot(q, u), dot(q, w)],
    det = uu * ww - uw * uw; // 넓이의 두 배를 제곱한 값
  if (det < FLAT ** 2) return null;
  const [i, j] = [(ww * qu - uw * qw) / det, (uu * qw - uw * qu) / det];
  return [[1 - i - j, i, j], dot(q, out)];
}

/**
 * 서 있을 때 몸판에 얹힌 점마다 바로 밑의 삼각형과 뜬 높이를 적는다.
 * @param sewn pack.js가 묶은 옷, parts = 그 조각들. rides가 true인 조각이 몸판에 얹힌 부품이고, twins가 있는 조각이 몸통을 두르는 몸판이다
 * @returns 점마다 { v 점의 번호, under 삼각형의 세 점, share 세 점의 몫, up 뜬 높이(m), much 따라가는 정도 0~1 }
 */
export function ridersOf({ pos }, parts) {
  const panels = [],
    lying = [];
  let first = 0;
  for (const { cols, rows, twins, rides } of parts) {
    const block = { first, cols, rows, last: first + cols * rows };
    if (twins) panels.push(block);
    if (rides) lying.push(block);
    first = block.last;
  }
  if (!lying.length) return [];
  const cells = panels.flatMap(({ first: from, last }) =>
      Array.from({ length: last - from }, (_, k) => from + k),
    ),
    find = nearest(pos, cells),
    riders = [];
  for (const { first: from, last } of lying)
    for (let v = from; v < last; v++) {
      const p = read(pos, v),
        [[, near]] = find(p, 1),
        panel = panels.find((q) => near < q.last && near >= q.first),
        r = Math.floor((near - panel.first) / panel.cols),
        c = (near - panel.first) % panel.cols;
      // 가장 가까운 점에 붙은 네모칸 넷을 둘로 나눈 삼각형 가운데, 점이 가장 안쪽에 드는 것
      let best = null;
      for (const i of [r - 1, r])
        for (const j of [c - 1, c]) {
          if (i < 0 || j < 0 || i > panel.rows - 2 || j > panel.cols - 2) continue;
          const a = panel.first + i * panel.cols + j,
            [b, d, e] = [a + 1, a + panel.cols, a + panel.cols + 1];
          for (const under of [
            [a, d, b],
            [b, d, e],
          ]) {
            const [share, up] =
              above(
                p,
                under.map((w) => read(pos, w)),
              ) ?? [];
            if (!share) continue;
            if (!best || Math.min(...share) > Math.min(...best.share)) best = { v, under, share, up };
          }
        }
      const much = best ? 1 - smooth(...LYING, Math.abs(best.up)) : 0;
      if (much > 0) riders.push({ ...best, much });
    }
  return riders;
}

/** 어떤 자세에서 옷의 점들이 놓인 자리(placed)를 고쳐, 얹힌 점들을 밑의 몸판 위로 같은 높이에 둔다. 고친 만큼을 far에 더한다 */
export function ride(riders, placed, far) {
  for (const { v, under, share, up, much } of riders) {
    const [a, b, c] = under.map((w) => read(placed, w)),
      out = unit(cross(minus(b, a), minus(c, a)));
    for (let k = 0; k < 3; k++) {
      const go =
        (a[k] * share[0] + b[k] * share[1] + c[k] * share[2] + out[k] * up - placed[v * 3 + k]) * much;
      placed[v * 3 + k] += go;
      far[v * 3 + k] += go;
    }
  }
}
