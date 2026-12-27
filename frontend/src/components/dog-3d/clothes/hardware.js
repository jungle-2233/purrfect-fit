// 옷에 다는 쇠붙이: 지퍼와 하네스 고리(D링)
import { mix } from "./grid.js";
import { emptyPart, move, rgb } from "./trims.js";

/** 등 가운데(또는 배 가운데)를 따라 내려가는 지퍼. 양쪽 천 띠, 이, 손잡이로 되어 있다.
 * @param zipper { fromCm, toCm 목솔기에서 잰 시작과 끝(toCm이 없으면 밑단까지), tapeColor, metalColor }
 */
export function makeZipper(
  body,
  surface,
  lens,
  thick,
  { fromCm = 0.3, toCm, tapeColor = "#3b3b3b", metalColor = "#c9c5bd" },
) {
  const from = fromCm / 100,
    to = Math.min(toCm ? toCm / 100 : 9, lens - 0.006),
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
      put(tape, surface.at(x, y, k % 6 ? 0.0007 + thick * 0.1 : 0), cloth, k === 3 ? 0.6 : 1);
    });
  // 이: 왼쪽과 오른쪽이 엇갈려 물린다
  const teeth = [],
    count = Math.floor((to - from) / 0.0022);
  for (let i = 0; i < count; i++) {
    const { p, right, tail, out } = surface.frame(
      surface.point((i % 2 ? 1 : -1) * 0.0009, from + (i + 0.5) * 0.0022),
      0.003,
    );
    teeth.push(box(p, right, tail, out, [0.0019, 0.00075, 0.0017 + thick * 0.1], metal, put));
  }
  const { p, right, tail, out } = surface.frame(surface.point(0, from + 0.004), 0.004);
  return [
    tape,
    ...teeth,
    box(p, right, tail, out, [0.0036, 0.0042, 0.0036], metal, put),
    box(move(p, [tail, 0.011]), right, tail, out, [0.0022, 0.0075, 0.0034], metal, put),
  ];
}

/** 하네스 줄을 거는 D링. 가죽 조각으로 등에 달려 있다.
 * @param ring { atCm: [옆, 아래](또는 at 겉면의 자리: surface.js의 seek), widthCm, metalColor, leatherColor }
 */
export function makeRing(
  body,
  surface,
  thick,
  { atCm = [0, 6], at, widthCm = 2.4, metalColor = "#c8a96a", leatherColor = "#8a5a34" },
) {
  const [x, y] = atCm.map((v) => v / 100),
    r = widthCm / 200,
    { p, right, tail, out } = surface.frame(at ?? surface.point(x, y), 0.008),
    [s, c] = body.polar(...p),
    put = (part, q, tint, dark = 1) => {
      part.pos.push(...q);
      part.uv.push(0, 0);
      part.edge.push(dark, 9);
      part.tint.push(...tint);
      part.s.push(s);
      part.c.push(c);
    },
    up = 0.0016 + thick * 0.4,
    // 가죽 조각: 고리를 감싸 앞뒤로 박은 띠
    leather = box(p, right, tail, out, [r * 0.62, r * 1.05, up + 0.0006], [...rgb(leatherColor), 0.5], put),
    // 고리: 아래쪽(꼬리 쪽)은 둥글고 위쪽은 곧은 D 모양. 조금 들려 있다
    SIDES = 8,
    ROUND = 40,
    hoop = emptyPart(SIDES + 1, ROUND + 1, [2, 1]),
    bend = (t) => {
      const g = (t % 1) * 2 * Math.PI,
        sin = Math.sin(g),
        a = Math.cos(g) * r,
        b = Math.max(sin, -0.12) * r * 1.15;
      return move(p, [right, a], [tail, b + r * 0.35], [out, up + 0.0018 + Math.max(0, b) * 0.22]);
    };
  for (let i = 0; i <= ROUND; i++) {
    const t = i / ROUND,
      q = bend(t),
      ahead = bend(t + 0.004),
      way = ahead.map((v, k) => v - q[k]),
      l = Math.hypot(...way) || 1,
      a = out,
      b = [way[1] * a[2] - way[2] * a[1], way[2] * a[0] - way[0] * a[2], way[0] * a[1] - way[1] * a[0]].map(
        (v) => v / l,
      );
    for (let j = 0; j <= SIDES; j++) {
      const g = (j / SIDES) * 2 * Math.PI;
      put(hoop, move(q, [a, Math.cos(g) * 0.0013], [b, Math.sin(g) * 0.0013]), [...rgb(metalColor), 0.5]);
    }
  }
  return [leather, hoop];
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
