// 만들어 둔 옷 겉면에서 "목솔기에서 몇 cm, 등 가운데에서 옆으로 몇 cm"인 자리를 찾는다. 단추, 주머니, 카라 같은 부품을 붙일 때 쓴다.
import { clamp, COLS, mix } from "./grid.js";

const TOP = COLS / 2; // 등 가운데 칸
const STEPS = 4; // 천 조각(patch)의 가운데에서 끝까지 걸어가는 걸음 수
const REACH = 0.006; // 걸어갈 때 기울기를 재는 폭(m)
const around = (c) => ((c % COLS) + COLS) % COLS; // 한 바퀴를 넘은 칸 번호를 되돌린다
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * @param cloth tube.js가 만든 겉면. spot(점 번호, 더 띄울 거리) => 자리, lens = 칸마다의 길이(m), wants = 줄마다 옷의 둘레(m), hole = 점마다 앞다리 구멍까지의 거리(안쪽은 음수)
 */
export function makeSurface({ rows, spot, share, wants, lens, hole, armIn = (part) => part }) {
  const parts = Float32Array.from({ length: TOP + 1 }, (_, k) => share(TOP - k)); // 등 가운데 0 ~ 배 가운데 1
  const rowOf = (y) => clamp(Math.round((y / lens[TOP]) * (rows - 1)), 0, rows - 1);
  /** 칸 c(소수)에서 목솔기부터 밑단까지의 길이 */
  const longAt = (c) => {
    const col = around(c);
    return mix(lens[col | 0], lens[((col | 0) + 1) % COLS], col % 1);
  };
  /** 칸 c(소수)의 목솔기에서 y(m) 내려온 자리. 밑단을 넘으면 밑단에서 멈춘다 */
  function down(c, y, up = 0) {
    const col = around(c),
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
  /** 등 가운데에서 옆으로 x(m), 목솔기에서 y(m)인 자리. [칸, 그 칸에서 내려온 길이]로 적는다 */
  const point = (x, y) => [columnOf(x, y), y];
  /** 배 가운데에서 옆으로 x(m), 목솔기에서 y(m)인 자리 */
  const below = (x, y) => {
    const half = wants[rowOf(y)] / 2;
    return [columnOf(x < 0 ? half + x : x - half || -half, y), y];
  };
  /** 사진에 찍힌 자리(무늬 그림의 비율)를 겉면에서 찾는다. turn = 왼쪽 배 가운데 -1 ~ 등 가운데 0 ~ 오른쪽 배 가운데 1, part = 목솔기 0 ~ 밑단 1 */
  const turned = (turn, part) => {
    const goal = clamp(Math.abs(turn), 0, 1);
    let k = 1;
    while (k < TOP && parts[k] < goal) k++;
    const c = TOP + (turn < 0 ? -1 : 1) * (k - 1 + clamp((goal - parts[k - 1]) / (parts[k] - parts[k - 1] || 1), 0, 1));
    let row = 0; // 무늬에서 그 줄이 처음 나오는 자리(wrap.js)
    while (row < 1 && armIn(row, goal) < part) row += 0.004;
    return [c, clamp(row, 0, 1) * longAt(c)];
  };
  /**
   * 부품에 적힌 자리를 겉면에서 찾는다. 사진에서 읽은 자리(atTurn)는 무늬와 꼭 맞고, 사람이 적은 자리(atCm, atShare)는 cm로 잰다.
   * @param part { atTurn [둘레, 줄] | atCm [옆, 아래] | atShare [옆 cm, 아래로 간 몫], on "belly"면 배 가운데에서 잰다 }, dx·dy = 더 옮길 거리(m)
   */
  const seek = ({ on, atTurn, atCm, atShare }, dx = 0, dy = 0) => {
    if (atTurn) {
      const [c, y] = turned(...atTurn);
      return [c + (dx * COLS) / wants[rowOf(y)], y + dy];
    }
    const under = on === "belly",
      [x, y] = atCm ? atCm.map((v) => v / 100) : [atShare[0] / 100, atShare[1] * lens[under ? 0 : TOP]];
    return (under ? below : point)(x + dx, y + dy);
  };
  const at = (x, y, up = 0) => down(columnOf(x, y), y, up);
  /** seek의 atTurn을 거꾸로 읽는다: 자리 => 사진에 찍힌 자리 [둘레, 줄] */
  const turnOf = ([c, y]) => {
    const col = around(c),
      far = Math.abs(col - TOP),
      k = Math.min(TOP - 1, far | 0),
      turn = mix(parts[k], parts[k + 1], far - k);
    return [Math.sign(col - TOP) * turn, armIn(clamp(y / longAt(c), 0, 1), turn)];
  };
  /** 자리에서 밑단까지 남은 길이(m). 밑단을 넘은 자리면 음수 */
  const room = ([c, y]) => longAt(c) - y;
  /** 자리에 천이 있는지. 목솔기 위거나 앞다리 구멍이거나 배 가운데를 넘으면 없다 */
  function covers([c, y]) {
    const i = clamp(Math.round((y / longAt(c)) * (rows - 1)), 0, rows - 1);
    return y >= 0 && c >= 0 && c <= COLS && hole[i * COLS + (Math.round(c) % COLS)] > 0;
  }
  /** 자리에서 칸이 하나 늘 때(side)와 1m 내려갈 때(fall) 옮겨 가는 거리와 방향. reach = 재는 폭(m) */
  function slope([c, y], reach) {
    const dc = (reach * COLS) / wants[rowOf(y)],
      on = clamp(y, reach, longAt(c) - reach),
      side = minus(down(c + dc, on), down(c - dc, on)).map((v) => v / (2 * dc)),
      fall = minus(down(c, on + reach), down(c, on - reach)).map((v) => v / (2 * reach)),
      tail = unit(fall),
      out = unit(cross(tail, side));
    return { side, fall, tail, out, right: cross(out, tail) };
  }
  /** 자리와 그 자리의 서로 직각인 세 방향: out = 겉, right = 옆(x가 커지는 쪽), tail = 밑단 쪽 */
  function frame(spot, reach = 0.004) {
    const { right, tail, out } = slope(spot, reach);
    return { p: down(...spot), right, tail, out };
  }
  /** 천 위를 dir 쪽으로 far(m)만큼 곧게 걸어간 자리와, 거기서 앞을 보는 방향 */
  function walk({ spot: [c, y], dir }, far) {
    let to = { spot: [c, y], dir };
    // 먼저 절반을 걸어 보고, 거기서 잰 기울기로 처음부터 다시 걷는다
    for (const long of [far / 2, far]) {
      const { side, fall, out } = slope(to.spot, REACH),
        lean = dot(dir, out),
        d = unit(dir.map((v, k) => v - out[k] * lean)), // 천이 휜 만큼 방향도 따라 휜다
        [ss, sf, ff, ds, df] = [
          dot(side, side),
          dot(side, fall),
          dot(fall, fall),
          dot(d, side),
          dot(d, fall),
        ],
        per = long / (ss * ff - sf * sf);
      to = { spot: [c + (ds * ff - df * sf) * per, y + (df * ss - ds * sf) * per], dir: d };
    }
    return to;
  }
  /** 자리에서 dir 쪽으로 천을 따라 far(m)만큼 간 자리 */
  const go = (spot, dir, far) => walk({ spot, dir }, far).spot;
  /**
   * 자리 center에 놓은 네모난 천 조각. 칸과 y는 몸의 굴곡을 따라 벌어지고 기울어서 그대로 재면 네모가 늘어난다.
   * 그래서 가운데에서 밑단 쪽으로 곧게 걸어가고, 걸음마다 직각으로 옆으로 걸어가며 잰다.
   * @returns (dx, dy) => 가운데에서 옆으로 dx, 밑단 쪽으로 dy(m) 간 자리. wide와 long(m)을 넘으면 끝에서 멈춘다
   */
  function patch(center, wide, long) {
    const line = (from, far) => {
      const spots = [from];
      for (let k = 0; k < STEPS; k++) {
        spots.push(walk(spots.at(-1), far / STEPS));
        spots.unshift(walk(spots[0], -far / STEPS));
      }
      return spots;
    };
    const table = line({ spot: center, dir: slope(center, REACH).tail }, long).map(({ spot, dir }) => {
      const { side, out } = slope(spot, REACH),
        right = cross(out, dir),
        way = Math.sign(dot(right, side)); // 천이 접힌 자리에서는 겉이 뒤집히므로 왼쪽과 오른쪽을 맞춘다
      return line({ spot, dir: right.map((v) => v * way) }, wide).map((step) => step.spot);
    });
    return (dx, dy) => {
      const [u, v] = [dx / wide, dy / long].map((t) => clamp((t + 1) * STEPS, 0, STEPS * 2 - 0.001)),
        [j, i] = [u | 0, v | 0];
      return [0, 1].map((k) =>
        mix(
          mix(table[i][j][k], table[i][j + 1][k], u - j),
          mix(table[i + 1][j][k], table[i + 1][j + 1][k], u - j),
          v - i,
        ),
      );
    };
  }
  return { down, point, below, turned, turnOf, seek, room, covers, at, frame, go, patch };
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
