// 만들어 둔 옷 겉면에서 "목솔기에서 몇 cm, 등 가운데에서 옆으로 몇 cm"인 자리를 찾는다. 단추, 주머니, 카라 같은 부품을 붙일 때 쓴다.
import { clamp, COLS, mix } from "./grid.js";

const TOP = COLS / 2; // 등 가운데 칸

/**
 * @param cloth tube.js가 만든 겉면. spot(점 번호, 더 띄울 거리) => 자리, lens = 칸마다의 길이(m), wants = 줄마다 옷의 둘레(m), hole = 점마다 앞다리 구멍까지의 거리(안쪽은 음수)
 */
export function makeSurface({ rows, spot, share, wants, lens, hole }) {
  const parts = Float32Array.from({ length: TOP + 1 }, (_, k) => share(TOP - k)); // 등 가운데 0 ~ 배 가운데 1
  const rowOf = (y) => clamp(Math.round((y / lens[TOP]) * (rows - 1)), 0, rows - 1);
  /** 칸 c(소수)에서 목솔기부터 밑단까지의 길이 */
  const longAt = (c) => mix(lens[(c | 0) % COLS], lens[((c | 0) + 1) % COLS], c % 1);
  /** 칸 c(소수)의 목솔기에서 y(m) 내려온 자리. 밑단을 넘으면 밑단에서 멈춘다 */
  function down(c, y, up = 0) {
    const col = ((c % COLS) + COLS) % COLS,
      j = col | 0,
      j1 = (j + 1) % COLS,
      b = col - j,
      i = clamp((y / mix(lens[j], lens[j1], b)) * (rows - 1), 0, rows - 1.001),
      k = i | 0,
      a = i - k,
      [p, q, r, s] = [
        spot(k * COLS + j, up),
        spot(k * COLS + j1, up),
        spot((k + 1) * COLS + j, up),
        spot((k + 1) * COLS + j1, up),
      ];
    return p.map((v, n) => mix(mix(v, q[n], b), mix(r[n], s[n], b), a));
  }
  /** 등 가운데에서 옆으로 x(m)인 칸. 넘으면 배 가운데 */
  function columnOf(x, y) {
    const goal = clamp((Math.abs(x) * 2) / wants[rowOf(y)], 0, 1);
    let k = 1;
    while (k < TOP && parts[k] < goal) k++;
    return TOP + Math.sign(x) * (k - 1 + clamp((goal - parts[k - 1]) / (parts[k] - parts[k - 1] || 1), 0, 1));
  }
  /** (x, y)에서 밑단까지 남은 길이(m). 밑단을 넘은 자리면 음수 */
  const room = (x, y) => longAt(columnOf(x, y)) - y;
  /** (x, y)에 천이 있는지. 앞다리 구멍이거나 배 가운데를 넘으면 없다 */
  function covers(x, y) {
    const c = columnOf(x, y),
      i = clamp(Math.round((y / longAt(c)) * (rows - 1)), 0, rows - 1);
    return y >= 0 && Math.abs(x) * 2 <= wants[rowOf(y)] && hole[i * COLS + (Math.round(c) % COLS)] > 0;
  }
  const at = (x, y, up = 0) => down(columnOf(x, y), y, up);
  /** 자리와 그 자리의 세 방향: out = 겉, right = 옆(x가 커지는 쪽), tail = 밑단 쪽 */
  function frame(x, y, reach = 0.004) {
    const p = at(x, y),
      right = unit(minus(at(x + reach, y), at(x - reach, y))),
      tail = unit(minus(at(x, y + reach), at(x, y - reach))),
      out = unit(cross(tail, right));
    return { p, right, tail, out };
  }
  return { down, columnOf, room, covers, at, frame };
}

export const minus = (a, b) => a.map((v, k) => v - b[k]);
export const unit = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
