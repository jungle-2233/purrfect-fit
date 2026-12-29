// 옷에 다는 쇠붙이: 지퍼와 하네스 고리(D링)
import { mix } from "./grid.js";
import { emptyPart, move, rgb } from "./trims.js";

const METAL = [2.3, 1]; // 결의 종류(cloth-shader.js의 aHow): 둘레가 비치는 쇠

/** 등 가운데(또는 배 가운데)를 따라 내려가는 지퍼. 양쪽 천 띠, 이, 손잡이로 되어 있다.
 * @param zipper { on "back"(기본) | "belly", fromCm, toCm 목솔기에서 잰 시작과 끝(toCm이 없으면 밑단까지). fromShare, toShare로 적으면 목솔기 0 ~ 밑단 1,
 *   tapeColor, metalColor 이의 색, toothMm 이 하나의 간격, pullAt 손잡이가 있는 끝 "neck"(기본) | "hem", pullColor 손잡이의 색(없으면 이와 같다),
 *   pullCm 손잡이의 [폭, 길이], neck 세운 목 끝까지 올라가는지(parts.js) }
 */
export function makeZipper(
  body,
  surface,
  lens,
  thick,
  { on = "back", fromCm = 0.3, toCm, fromShare, toShare, tapeColor = "#3b3b3b", metalColor = "#c9c5bd", toothMm = 2.2, pullAt = "neck", pullColor = metalColor, pullCm = [0.44, 1.5] },
  pull = true,
) {
  const point = on === "belly" ? surface.below : surface.point,
    from = fromShare === undefined ? fromCm / 100 : Math.max(0.002, fromShare * lens),
    to = Math.min(toCm ? toCm / 100 : (toShare ?? 9) * lens, lens - (pullAt === "hem" ? 0.002 : 0.006)),
    n = Math.max(8, Math.round((to - from) / 0.004)),
    tape = emptyPart(7, n + 1, [2, 1], {
      open: true,
      sewn: [1.6, 4.4].map((k) => Array.from({ length: n + 1 }, (_, i) => [i, k])), // 양쪽 띠를 박은 줄
    }),
    metal = [...rgb(metalColor), 0.5],
    cloth = [...rgb(tapeColor), 0.5],
    put = (part, p, tint, dark = 1, at = p) => {
      const [s, c] = body.polar(...at);
      part.pos.push(...p);
      part.uv.push(0, 0);
      part.edge.push(dark, 9);
      part.tint.push(...tint);
      part.s.push(s);
      part.c.push(c);
    };
  for (let i = 0; i <= n; i++)
    [-0.0062, -0.0058, -0.0026, 0, 0.0026, 0.0058, 0.0062].forEach((x, k) => {
      const y = mix(from, to, i / n);
      put(tape, surface.down(...point(x, y), k % 6 ? 0.0007 + thick * 0.1 : 0), cloth, k === 3 ? 0.6 : 1);
    });
  // 이: 왼쪽과 오른쪽이 엇갈려 물린다
  const teeth = [],
    big = toothMm / 2.2,
    count = Math.floor((to - from) / (toothMm / 1000));
  for (let i = 0; i < count; i++) {
    const { p, right, tail, out } = surface.frame(
      point((i % 2 ? 1 : -1) * 0.0009 * big, from + ((i + 0.5) * toothMm) / 1000),
      0.003,
    );
    teeth.push(box(p, right, tail, out, [0.0019 * big, 0.00075 * big, 0.0017 + thick * 0.1], metal, put));
  }
  const low = pullAt === "hem",
    { p, right, tail, out } = surface.frame(point(0, low ? to - 0.004 : from + 0.004), 0.004),
    shine = [...rgb(pullColor), 0.5],
    [wide, long] = pullCm.map((cm) => cm / 200),
    end = surface.frame(point(0, from + 0.002), 0.003);
  return [
    tape,
    ...teeth,
    ...(pull
      ? [
          box(p, right, tail, out, [0.0036, 0.0042, 0.0036], shine, put),
          box(move(p, [tail, 0.0035 + long]), right, tail, out, [wide, long, 0.0034], shine, put),
          ...(low ? [box(end.p, end.right, end.tail, end.out, [0.0024, 0.0016, 0.0026], shine, put)] : []), // 위쪽 끝의 쇠
        ]
      : []),
  ];
}

// 고리를 한 바퀴 도는 선. t = 0 ~ 1, 값은 [곧은 막대를 따라, 막대에서 둥근 쪽으로] 간 거리(고리 폭의 반의 몇 배)
const HOOPS = {
  /** 한쪽이 곧은 D */
  d: (t) => [Math.cos(t * 2 * Math.PI), Math.max(Math.sin(t * 2 * Math.PI), -0.12) * 1.15],
  /** 끝이 좁은 A */
  a: (t) => {
    const g = t * 2 * Math.PI,
      up = Math.max(Math.sin(g), -0.12);
    return [Math.cos(g) * (1 - 0.32 * Math.max(0, up)), up * 1.75];
  },
};

/** 하네스 줄을 거는 고리. 가죽 조각으로 옷에 달려 있다.
 * @param ring { atCm: [옆, 아래](또는 at 겉면의 자리: surface.js의 seek), widthCm, metalColor, leatherColor null이면 가죽 조각이 없다(raised.js의 띠에 꿴 고리),
 *   kind "d"(기본) | "a", turnDeg 둥근 쪽이 보는 방향(0 = 옆, 90 = 밑단 쪽), wireMm 쇠의 굵기, liftMm 가죽 조각이 없을 때 막대의 가운데가 옷감에서 뜬 높이, leanDeg 들린 각도 }
 */
export function makeRing(
  body,
  surface,
  thick,
  {
    atCm = [0, 6],
    at,
    widthCm = 2.4,
    metalColor = "#c8a96a",
    leatherColor = "#8a5a34",
    kind = "d",
    turnDeg = 90,
    wireMm = 2.6,
    liftMm = 0,
    leanDeg,
  },
) {
  const [x, y] = atCm.map((v) => v / 100),
    r = widthCm / 200,
    { p, right, tail, out } = surface.frame(at ?? surface.point(x, y), 0.008),
    [turnSin, turnCos] = [Math.sin, Math.cos].map((f) => f((turnDeg * Math.PI) / 180)),
    ahead = turnDeg === 90 ? tail : move([0, 0, 0], [right, turnCos], [tail, turnSin]), // 둥근 쪽
    bar = turnDeg === 90 ? right : move([0, 0, 0], [right, turnSin], [tail, -turnCos]), // 곧은 막대를 따라
    [s, c] = body.polar(...p),
    put = (part, q, tint, dark = 1) => {
      part.pos.push(...q);
      part.uv.push(0, 0);
      part.edge.push(dark, 9);
      part.tint.push(...tint);
      part.s.push(s);
      part.c.push(c);
    },
    up = leatherColor ? 0.0016 + thick * 0.4 : liftMm / 1000 - 0.0018,
    wire = wireMm / 2000,
    lean = leanDeg === undefined ? 0.22 : Math.sin((leanDeg * Math.PI) / 180),
    lay = leanDeg === undefined ? 1 : Math.cos((leanDeg * Math.PI) / 180),
    // 가죽 조각: 고리를 감싸 앞뒤로 박은 띠
    leather =
      leatherColor &&
      box(p, right, tail, out, [r * 0.62, r * 1.05, up + 0.0006], [...rgb(leatherColor), 0.5], put),
    // 고리: 한쪽은 곧고 반대쪽은 둥글다. 조금 들려 있다
    SIDES = 8,
    ROUND = 40,
    hoop = emptyPart(SIDES + 1, ROUND + 1, METAL),
    bend = (t) => {
      const [a, b] = HOOPS[kind](t % 1).map((v) => v * r);
      return move(
        p,
        [bar, a],
        [ahead, b * lay + (leather ? r * 0.35 : 0)],
        [out, up + 0.0018 + Math.max(0, b) * lean],
      );
    };
  for (let i = 0; i <= ROUND; i++) {
    const t = i / ROUND,
      q = bend(t),
      next = bend(t + 0.004),
      way = next.map((v, k) => v - q[k]),
      l = Math.hypot(...way) || 1,
      a = out,
      b = [way[1] * a[2] - way[2] * a[1], way[2] * a[0] - way[0] * a[2], way[0] * a[1] - way[1] * a[0]].map(
        (v) => v / l,
      );
    for (let j = 0; j <= SIDES; j++) {
      const g = (j / SIDES) * 2 * Math.PI;
      put(hoop, move(q, [a, Math.cos(g) * wire], [b, Math.sin(g) * wire]), [...rgb(metalColor), 0.5]);
    }
  }
  return leather ? [leather, hoop] : [hoop];
}

/** 모서리가 조금 둥근 납작한 상자. half = [옆, 앞뒤, 높이] */
function box(p, right, tail, out, [w, l, h], tint, put) {
  const part = emptyPart(13, 5, [2, 1]);
  for (const [far, up] of [
    [1, 0],
    [1, 0.75],
    [0.86, 1],
    [0.4, 1.02],
    [0, 1.02],
  ])
    for (let j = 0; j <= 12; j++) {
      const g = ((j + 0.5) / 12) * 2 * Math.PI,
        k = far / (Math.abs(Math.cos(g)) ** 6 + Math.abs(Math.sin(g)) ** 6) ** (1 / 6);
      put(
        part,
        move(p, [right, Math.cos(g) * k * w], [tail, Math.sin(g) * k * l], [out, up * h]),
        tint,
        1,
        p,
      );
    }
  return part;
}
