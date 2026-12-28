// 모자: 쓰지 않고 목 뒤로 넘겨 둔 모습. 목솔기에서 등 쪽으로 누운 주머니이고, 앞쪽 입구가 벌어져 안감이 보인다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const TOP = COLS / 2; // 등 가운데 칸
const OVER = 0.0016; // 목솔기에서 안감이 몸판 위로 뜨는 높이(m)
const USUAL = 0.36; // 상품에 깊이가 안 적혀 있을 때 모자의 깊이. 등 길이의 몇 배
const HALF = 40; // 등 가운데에서 한쪽 끝까지 나눈 칸 수
const REACH = 0.43; // 목 한 바퀴 가운데 모자가 한쪽으로 감는 몫. 0.5면 목 앞에서 맞닿는다
// 옆에서 본 모자의 단면. [목솔기에서 등 쪽으로 간 몫, 높이의 몫]. 바닥에서 시작해 뒤를 돌아 입구로 온다
const SECTION = [
  [0, 0],
  [0.2, 0.015],
  [0.42, 0.02],
  [0.64, 0.03],
  [0.82, 0.07],
  [0.94, 0.2],
  [1, 0.42],
  [0.98, 0.66],
  [0.89, 0.86],
  [0.75, 0.98],
  [0.62, 1.04],
  [0.5, 1.05],
  [0.4, 1.0],
  [0.32, 0.9],
];

/**
 * @param hood { depthCm 모자의 깊이(목솔기에서 정수리까지. 없으면 등 길이의 비율), thickMm 천 두께, color 몸판과 다른 색일 때, rimColor 입구 테두리 색, cordColor 끈 색 }
 */
export function makeHood(body, hood, { surface, neck, ring, thick, fabric, lens }) {
  const { thickMm = 3, color, rimColor, cordColor } = hood,
    depthCm = hood.depthCm ?? lens[TOP] * 100 * USUAL,
    S = body.scale,
    fine = refine(SECTION, 3),
    limp = 1 - smooth(1.6, 3, thickMm), // 1 = 바람막이처럼 얇은 천. 부풀지 않고 목 뒤에 주저앉아 구겨진다
    back = (depthCm / 100) * mix(0.74, 0.5, limp), // 넘긴 모자가 등에 놓이는 길이. 나머지는 접혀서 위로 온다
    high = back * mix(0.3, 0.27, limp) + thickMm / 1000,
    room = Math.max(0.003, body.head + 0.004 * S - neck),
    side = Math.min(0.018, room), // 목 옆에서 입구가 서는 높이
    rows = fine.length + 5,
    part = emptyPart(HALF * 2 + 1, rows, [0, 1], { open: true, flip: true }),
    rims = [],
    lines = [];
  for (let j = -HALF; j <= HALF; j++) {
    const q = Math.abs(j) / HALF,
      c = TOP + (j / HALF) * REACH * COLS,
      base = ring[((Math.round(c) % COLS) + COLS) % COLS],
      deep = back * (1 - q ** 1.7) ** 0.85, // 등 가운데가 가장 길고 목 앞으로 갈수록 짧아진다
      tall = high * (1 - q ** 2.6) ** 0.75,
      lap = (thickMm / 1000 + 0.001) * (1 - 0.92 * smooth(0.86, 1, q)),
      up = side * smooth(0.25, 0.7, q) * (1 - 0.9 * smooth(0.78, 1, q)), // 앞쪽 끝은 목선으로 낮아지며 사라진다
      sag = 1 + 0.05 * Math.sin(j * 0.55) + 0.035 * Math.sin(j * 1.21 + 1), // 눌려서 생긴 굴곡
      stand = standOn(c, base, deep),
      line = fine.map(([d, h], i) => {
        const t = i / (fine.length - 1),
          crumple = limp * back * 0.11 * smooth(0.12, 0.4, t) * (1 - 0.5 * q) * creases(j / HALF, t),
          rim = smooth(0.55, 1, t); // 입구에 가까울수록 목 쪽으로 올라온다
        return stand(
          d * deep - up * rim,
          (i ? (thick * 0.4 + 0.0006) * smooth(0, 0.06, t) : OVER - base.low) +
            h * tall * (t > 0.4 ? sag : 1) +
            lap * smooth(0, 0.3, t) * (0.4 + 0.6 * q) +
            crumple,
          smooth(0.05, 0.4, h),
        );
      });
    // 안감의 끝은 몸판의 끝을 감싸고 목 안쪽으로 들어간다. 몸판의 색이 안감 위로 테처럼 비치지 않는다
    line.unshift(...[-0.004, OVER].map((h) => body.place(base.s + OVER, base.c, base.r - base.low + h)));
    // 입구는 안으로 접는다
    const end = line.at(-1),
      way = unit(minus(end, line.at(-3))),
      down = unit(minus(at(c, base, 0.01, 0), at(c, base, 0.01, 0.01)));
    for (const [f, d] of [
      [0.5, 0.25],
      [0.35, 0.7],
      [-0.6, 1],
    ])
      line.push(end.map((v, k) => v + way[k] * f * lap + down[k] * d * lap));
    lines.push(line);
  }
  smoothAcross(lines, limp ? 4 : 14);
  const whole = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    tint = rimColor ? [...rgb(rimColor), 0.5] : null;
  for (let i = 0; i < rows; i++)
    lines.forEach((line, j) => {
      const p = line[i],
        [s, c] = body.polar(...p),
        mid = Math.abs(j - HALF);
      part.pos.push(...p);
      part.uv.push(...fabric.piece(((j - HALF) / HALF) * depthCm * 0.9 + 20, (i / rows) * depthCm * 1.7));
      part.edge.push(mid === 0 ? 0.66 : i === rows - 7 ? 0.8 : 1, 9); // 가운데 솔기와 입구 박음질
      part.tint.push(...(tint && i >= rows - 7 ? tint : whole));
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
      if (i === rows - 3) rims.push(p);
    });
  // 입구를 접어 박은 줄과 가운데 솔기의 양옆을 박은 줄
  part.sewn = [
    lines.slice(3, -3).map((_, j) => [rows - 7.5, j + 3]),
    ...[-0.8, 0.8].map((x) => Array.from({ length: rows - 11 }, (_, i) => [i + 3, HALF + x])),
  ];
  const parts = [part];
  if (cordColor)
    for (const j of [0, HALF * 2])
      parts.push(makeCord(body, lines[j].at(-3), surface, j ? 1 : -1, cordColor));
  return { parts, rims };

  /**
   * 목 뒤가 오목한 강아지에서는 자리마다 겉을 보는 방향이 가운데로 모여, 겉으로 띄운 모자가 뒤집힌다.
   * 그래서 바닥에서 떨어진 천(free = 1)은 목솔기에서 모자 끝까지 매끈하게 건너고, 한 줄이 모두 같은 방향으로 뜬다.
   */
  function standOn(c, base, deep) {
    const steps = [0.1, 0.3, 0.5, 0.7, 0.9],
      floor = (d) => at(c, base, d, 0),
      [from, to] = [floor(0), floor(deep)],
      ways = steps.map((a) => unit(minus(at(c, base, a * deep, 0.004), floor(a * deep)))),
      out = unit([0, 1, 2].map((k) => ways.reduce((sum, way) => sum + way[k], 0))),
      bridge = (a) => from.map((v, k) => mix(v, to[k], a)),
      // 등이 볼록하면 가장 볼록한 만큼 둥글게 넘는다
      bump = Math.max(
        0,
        ...steps.map((a) => minus(floor(a * deep), bridge(a)).reduce((sum, v, k) => sum + v * out[k], 0)),
      );
    return (d, h, free) => {
      const a = clamp(d / (deep || 1), 0, 1),
        under = d < 0 ? floor(d) : bridge(a).map((v, k) => v + out[k] * bump * 4 * a * (1 - a));
      return at(c, base, d, h).map((v, k) => mix(v, under[k] + out[k] * h, free));
    };
  }

  /** 목솔기에서 등 쪽으로 d(m), 겉으로 h(m)인 자리. d가 음수면 목 쪽으로 올라간다 */
  function at(c, base, d, h) {
    if (d >= 0) return surface.down(c, d, h);
    const s = base.s - d,
      on = Math.min(s, body.total),
      inner = body.read(body.R, on, c) + body.lay(on, c, 0.15);
    return body.place(s, c, Math.max(inner, base.r * (1 + d * 3)) + h);
  }
}

/** 얇은 천이 구겨진 골(-1~1). x = 모자를 가로질러 -1~1, t = 바닥 0 ~ 입구 1. 등은 둥글고 골은 좁다 */
function creases(x, t) {
  const bend = Math.sin(x * 6.1 + 1.3) * 0.5 + Math.sin(t * 6 + x * 3.7) * 0.4,
    fold = (u) => 2 * Math.abs(Math.sin(u)) ** 0.6 - 1;
  return 0.5 * fold(t * 8 + bend * 2.2 + x * 2.4) + 0.5 * fold(x * 13 - t * 5 + bend * 2);
}

/** 모자 끈: 목 앞에서 가슴으로 늘어진다 */
function makeCord(body, from, surface, side, color) {
  const [, c0] = body.polar(...from),
    SIDES = 6,
    RINGS = 14,
    long = 0.055 * body.scale,
    part = emptyPart(SIDES + 1, RINGS, [2, 1], { flip: true }),
    tint = [...rgb(color), 0.5],
    center = (t) => surface.down(c0 - side * 0.6 * t, 0.002 + long * t, 0.0035 + 0.002 * Math.sin(t * 5));
  for (let i = 0; i < RINGS; i++) {
    const t = i / (RINGS - 1),
      p = center(t),
      way = unit(minus(center(Math.min(1, t + 0.05)), center(Math.max(0, t - 0.05)))),
      a = unit(cross(way, [0, 0.3, 1])),
      b = cross(way, a),
      r = i === RINGS - 1 ? 0 : 0.0017 * (t > 0.86 ? 1.5 : 1), // 끝은 매듭
      [s, c] = body.polar(...p);
    for (let j = 0; j <= SIDES; j++) {
      const g = (j / SIDES) * 2 * Math.PI;
      part.pos.push(...p.map((v, k) => v + (a[k] * Math.cos(g) + b[k] * Math.sin(g)) * r));
      part.uv.push(0, 0);
      part.edge.push(1, 9);
      part.tint.push(...tint);
      part.s.push(s);
      part.c.push(c % COLS);
    }
  }
  return part;
}

/** 점 사이를 매끈하게 times배로 나눈다 */
function refine(points, times) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++)
    for (let k = 0; k < times; k++) {
      const t = k / times,
        [a, b, c, d] = [-1, 0, 1, 2].map((n) => points[clamp(i + n, 0, points.length - 1)]);
      out.push(
        b.map(
          (v, n) =>
            v +
            0.5 *
              t *
              (c[n] - a[n] + t * (2 * a[n] - 5 * v + 4 * c[n] - d[n] + t * (3 * (v - c[n]) + d[n] - a[n]))),
        ),
      );
    }
  return [...out, points.at(-1)];
}

/** 모자는 몸판의 접힌 주름을 따라가지 않고 그 위에 얹힌다. 펴면 조금 오므라들므로, 몸판에 붙은 첫 줄들은 덜 펴서 몸판 속으로 들어가지 않게 한다 */
function smoothAcross(lines, times) {
  for (let n = 0; n < times; n++) {
    const was = lines.map((line) => line.map((p) => p));
    for (let j = 1; j < lines.length - 1; j++)
      lines[j] = was[j].map((p, i) =>
        n > 1 + Math.max(0, i - 5) * 2
          ? p
          : p.map((v, k) => mix(v, (was[j - 1][i][k] + was[j + 1][i][k]) / 2, 0.5)),
      );
  }
}
