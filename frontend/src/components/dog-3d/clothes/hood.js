// 모자: 쓰지 않고 목 뒤로 넘겨 둔 모습. 목솔기에서 등 쪽으로 누운 주머니이고, 앞쪽 입구가 벌어져 안감이 보인다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { makeEars } from "./ears.js";
import { bindEdge } from "./piping.js";
import { makePlush, plainSeat } from "./plush.js";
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

// 솜이나 털이 든 도톰한 모자의 단면. 목 뒤에 자루처럼 부풀고, 입구가 목에 붙어 안감이 거의 안 보인다
const FULL = [
  [0, 0],
  [0.3, 0.01],
  [0.58, 0.015],
  [0.82, 0.04],
  [0.96, 0.16],
  [1.03, 0.36],
  [1.02, 0.58],
  [0.93, 0.79],
  [0.77, 0.94],
  [0.58, 1.02],
  [0.39, 1.05],
  [0.22, 1.03],
  [0.1, 0.98],
  [0.02, 0.88],
];

/**
 * @param hood { depthCm 모자의 깊이(목솔기에서 정수리까지), deep 깊이가 cm로 없을 때 등 길이의 몇 배인지, thickMm 천 두께,
 *   full 부푼 정도 0~1(0이면 납작하게 눕고, 1이면 패딩이나 털 모자처럼 자루 모양), color 몸판과 다른 색일 때, rimColor 입구 테두리 색, cordColor 끈 색,
 *   fur 모자 천의 털(fur.js), rimFur 입구에 두른 털 { color, wideCm, mm }, ears 귀(ears.js), plush 솜 조각(plush.js. 자리는 [옆 -1~1, 목솔기 0 ~ 입구 1]) }
 */
export function makeHood(body, hood, { surface, neck, ring, thick, fabric, lens }) {
  const { thickMm = 3, full = 0, color, rimColor, cordColor, fur, rimFur, ears, plush } = hood,
    depthCm = hood.depthCm ?? lens[TOP] * 100 * (hood.deep ?? USUAL),
    S = body.scale,
    fine = refine(SECTION.map((spot, i) => spot.map((v, k) => mix(v, FULL[i][k], full))), 3),
    limp = 1 - smooth(1.6, 3, thickMm), // 1 = 바람막이처럼 얇은 천. 부풀지 않고 목 뒤에 주저앉아 구겨진다
    back = (depthCm / 100) * mix(mix(0.74, 0.5, limp), 0.7, full), // 넘긴 모자가 등에 놓이는 길이. 나머지는 접혀서 위로 온다
    high = back * mix(mix(0.3, 0.27, limp), 0.6, full) + thickMm / 1000,
    room = Math.max(0.003, body.head + 0.004 * S - neck),
    side = Math.min(0.018, room), // 목 옆에서 입구가 서는 높이
    rows = fine.length + 5,
    part = emptyPart(HALF * 2 + 1, rows, [0, 1], { open: true, flip: true, rides: true }),
    rims = [],
    lines = [];
  for (let j = -HALF; j <= HALF; j++) {
    const q = Math.abs(j) / HALF,
      c = TOP + (j / HALF) * mix(REACH, 0.48, full) * COLS,
      base = ring[((Math.round(c) % COLS) + COLS) % COLS],
      deep = back * (1 - q ** mix(1.7, 1.35, full)) ** 0.85, // 등 가운데가 가장 길고 목 앞으로 갈수록 짧아진다
      tall = high * (1 - q ** 2.6) ** 0.75,
      lap = (thickMm / 1000 + 0.001) * (1 - 0.92 * smooth(0.86, 1, q)),
      up = side * smooth(0.25, 0.7, q) * (1 - 0.9 * smooth(0.78, 1, q)), // 앞쪽 끝은 목선으로 낮아지며 사라진다
      sag = 1 + 0.05 * Math.sin(j * 0.55) + 0.035 * Math.sin(j * 1.21 + 1), // 눌려서 생긴 굴곡
      stand = standOn(c, base, deep),
      line = fine.map(([d, h], i) => {
        const t = i / (fine.length - 1),
          crumple =
            limp * back * 0.11 * smooth(0.12, 0.4, t) * (1 - 0.5 * q) * creases(j / HALF, t) +
            full * back * 0.08 * smooth(0.15, 0.4, t) * (1 - smooth(0.82, 1, t)) * (1 - 0.6 * q) * folds(j / HALF, t),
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
  smoothAcross(lines, Math.round(mix(limp ? 4 : 14, 5, full)));
  const whole = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    tint = rimColor ? [...rgb(rimColor), 0.5] : null;
  for (let i = 0; i < rows; i++)
    lines.forEach((line, j) => {
      const p = line[i],
        [s, c] = body.polar(...p),
        mid = Math.abs(j - HALF);
      part.pos.push(...p);
      part.uv.push(
        ...(fabric.patch("hood", j / (HALF * 2), Math.max(0, i - 6) / (rows - 12)) ?? // 사진 속 모자의 뒷모습
          fabric.piece(((j - HALF) / HALF) * depthCm * 0.9 + 20, (i / rows) * depthCm * 1.7)),
      );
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
  if (fur) part.fur = { mm: 7, ...fur };
  if (rimFur) parts.push(...furRim(body, lines, rows - Math.round(full * 6), rimFur, S));
  const spot = (x, t) => {
    const [i, j] = [clamp(t, 0, 1) * (fine.length - 1), clamp((x + 1) * HALF, 0, HALF * 2)];
    return lines[Math.round(j)][Math.round(i)];
  };
  if (plush) parts.push(...makePlush(body, plush, plainSeat(spot, [0, -1, 0]), fabric));
  if (ears) {
    parts.push(...makeEars(body, { color: color ?? "#e8e2d8", ...ears }, spot, ears.fur ?? fur));
  }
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

/** 도톰한 천이 제 무게로 접힌 굵은 골(-1~1). 가운데 솔기에서 양옆 목 쪽으로 비스듬히 내려간다 */
function folds(x, t) {
  const fold = (u) => 1 - 2 * Math.abs(Math.sin(u)) ** 1.6;
  return 0.6 * fold(t * 7 - Math.abs(x) * 5 + 0.6) + 0.4 * fold(x * 5 + t * 3 + 1.1);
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

/** 모자 입구를 따라 두른 털 띠 */
function furRim(body, lines, rows, { color, wideCm = 2.4, mm = 18, perCm = 7, curl = 0.1 }, scale) {
  const end = rows - 4,
    line = lines.map((row) => {
      const [s, c] = body.polar(...row[end]);
      return { edge: row[end], back: row[end - 6], s: clamp(s, 0, body.total), c: c % COLS };
    }),
    part = bindEdge(line, { color, wideCm }, scale);
  // 입구는 앞에서 열려 있으므로 끝과 처음을 잇지 않는다
  const { cols } = part;
  for (const name of ["pos", "uv", "edge", "tint", "s", "c"]) {
    const size = part[name].length / (cols * part.rows);
    part[name] = part[name].filter((_, k) => ((k / size) | 0) % cols < cols - 1);
  }
  return [{ ...part, cols: cols - 1, open: true, fur: { mm, perCm, curl } }];
}
