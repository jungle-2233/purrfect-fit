// 플라스틱과 쇠로 된 작은 부품의 모양. 버클과 조절 고리를 이것들로 짜 맞춘다. 부품 하나는 한 덩어리로 움직여 휘지 않는다.
import { mix } from "./grid.js";
import { unit } from "./surface.js";
import { emptyPart, move, rgb } from "./trims.js";

export const HARD = [2, 1]; // 결의 종류(cloth-shader.js의 aHow): 매끈한 플라스틱과 쇠
export const WOVEN = [3, 1]; // 결을 모양으로 이미 만든 천(끈, 벨크로)

/** 색에 밝기를 곱한다 */
export const dye = (hex, light = 1) => [...rgb(hex).map((v) => Math.min(1, v * light)), 0.5];

/**
 * 부품 하나의 자리와 방향.
 * @param frame { p 가운데, along 길이 방향, across 폭 방향, out 겉 }(서로 직각), bend 길이 방향으로 휜 정도(끝으로 갈수록 bend × 거리²만큼 내려간다)
 * @param bind (조각, 점의 자리) => 따라갈 뼈를 적는다. 모든 점이 가운데의 뼈를 따라가야 모양이 휘지 않는다
 */
export function makeSolids({ p, along, across, out, bend = 0 }, bind) {
  const at = (u, v, n) => move(p, [along, u], [across, v], [out, n - bend * u * u]),
    made = [],
    put = (part, q, tint, shade) => {
      part.pos.push(...q);
      part.uv.push(0, 0);
      part.edge.push(shade, 9);
      part.tint.push(...tint);
      bind(part, p);
    },
    /** 고리처럼 이어지는 단면들을 놓는다. rings[i][j] = [u, v, n, 그늘] */
    skin = (rings, tint) => {
      const part = emptyPart(rings[0].length, rings.length, HARD, { stiff: p });
      for (const ring of rings) for (const [u, v, n, shade = 1] of ring) put(part, at(u, v, n), tint, shade);
      made.push(part);
    };
  return {
    parts: made,
    /**
     * 납작한 덩어리. 옆 모서리가 둥글고 윗면은 가운데가 조금 솟는다.
     * @param outline 가운데에서 다 보이는 테두리의 점들 [u, v]. low·high = 바닥과 윗면의 높이, soft = 둥근 모서리의 크기, crown = 가운데가 솟는 높이
     */
    slab(outline, low, high, tint, { soft = 0.0006, crown = 0.0003, middle = center(outline) } = {}) {
      const ring = (inset, n, shade = 1) =>
        [...outline, outline[0]].map(([u, v]) => {
          const [du, dv] = [u - middle[0], v - middle[1]],
            k = Math.max(0, 1 - inset / Math.hypot(du, dv));
          return [middle[0] + du * k, middle[1] + dv * k, n, shade];
        });
      const flat = (k, n) => [...outline, outline[0]].map(([u, v]) => [mix(middle[0], u, k), mix(middle[1], v, k), n]);
      skin(
        [
          ring(0, low, 0.62),
          ring(0, mix(low, high - soft, 0.5), 0.86),
          ring(0, high - soft),
          ring(soft * 0.3, high - soft * 0.3, 1.04),
          ring(soft, high, 1.04),
          flat(0.55, high + crown * 0.8),
          flat(0, high + crown),
        ],
        tint,
      );
    },
    /** 가운데가 뚫린 네모 틀. hole = 뚫린 네모의 크기 */
    frame([u0, v0], [long, wide], [holeLong, holeWide], low, high, tint, { round = 0.002, soft = 0.0006 } = {}) {
      const outer = roundRect(u0, v0, long, wide, round),
        inner = roundRect(u0, v0, holeLong, holeWide, Math.min(round * 0.5, holeLong * 0.4)),
        between = (t) => outer.map((q, k) => [mix(q[0], inner[k][0], t), mix(q[1], inner[k][1], t)]),
        s = Math.min(0.35, soft / Math.max(1e-4, Math.min(long - holeLong, wide - holeWide) / 2)),
        ring = (list, n, shade = 1) => [...list, list[0]].map(([u, v]) => [u, v, n, shade]);
      skin(
        [
          ring(outer, low, 0.62),
          ring(outer, high - soft),
          ring(between(s * 0.3), high - soft * 0.3, 1.04),
          ring(between(s), high, 1.04),
          ring(between(1 - s), high, 1.02),
          ring(between(1 - s * 0.3), high - soft * 0.3),
          ring(inner, high - soft, 0.85),
          ring(inner, low, 0.45),
        ],
        tint,
      );
    },
    /** 두 점을 잇는 둥근 막대 [u, v, n] */
    rod(from, to, r, tint) {
      const SIDES = 10,
        way = unit([0, 1, 2].map((k) => to[k] - from[k])),
        side = Math.abs(way[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0],
        other = Math.abs(way[2]) > 0.7 ? [0, 1, 0] : [0, 0, 1],
        rings = [
          [0, 0.2],
          [0.02, 0.8],
          [0.06, 1],
          [0.94, 1],
          [0.98, 0.8],
          [1, 0.2],
        ].map(([t, far]) =>
          Array.from({ length: SIDES + 1 }, (_, j) => {
            const g = (j / SIDES) * 2 * Math.PI,
              c = Math.cos(g) * r * far,
              up = Math.sin(g) * r * far;
            return [0, 1, 2].map((k) => mix(from[k], to[k], t) + side[k] * c + other[k] * up);
          }),
        );
      skin(way[0] + way[1] > 0 === side[1] > 0 ? rings : rings.reverse(), tint);
    },
  };
}

const center = (list) => [0, 1].map((k) => list.reduce((sum, q) => sum + q[k], 0) / list.length);

/** 모서리가 둥근 네모의 테두리. 가운데 [u, v], 크기 long × wide */
export function roundRect(u, v, long, wide, round) {
  const r = Math.min(round, long / 2, wide / 2),
    out = [];
  for (const [su, sv, from] of [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ])
    for (let k = 0; k <= 4; k++) {
      const g = ((from + k / 4) * Math.PI) / 2;
      out.push([u + su * (long / 2 - r) + Math.cos(g) * r, v + sv * (wide / 2 - r) + Math.sin(g) * r]);
    }
  return out;
}

/** 꺾은선으로 적은 테두리를 부드러운 곡선으로 잇는다 */
export function curve(points, steps = 5) {
  const n = points.length;
  return points.flatMap((b, i) => {
    const [a, c, d] = [points[(i + n - 1) % n], points[(i + 1) % n], points[(i + 2) % n]];
    return Array.from({ length: steps }, (_, k) => {
      const t = k / steps;
      return [0, 1].map(
        (q) =>
          b[q] + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + t * (3 * (b[q] - c[q]) + d[q] - a[q]))),
      );
    });
  });
}
