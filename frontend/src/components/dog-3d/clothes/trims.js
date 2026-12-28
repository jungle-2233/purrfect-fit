// 옷 겉면에 붙이는 작은 부품: 단추와 주머니
import { clamp, mix, smooth } from "./grid.js";
import { FLAP_OVER, FLAP_WIDER } from "./place.js";

const ROUND = 20; // 단추 둘레의 점 수
const BUTTON = [
  [1, 0],
  [1, 0.55],
  [0.93, 0.92],
  [0.8, 1],
  [0.68, 0.78],
  [0, 0.72],
]; // 단추의 옆모습 [가운데에서의 거리, 높이]. 가장자리가 도톰하다
const CELLS = 16; // 주머니 한 변의 칸 수

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const move = (p, ...steps) =>
  p.map((v, k) => steps.reduce((sum, [dir, far]) => sum + dir[k] * far, v));

/** 비어 있는 조각. how = [결의 종류, 몸에서 떨어진 부품인지](cloth-shader.js) */
export const emptyPart = (cols, rows, how, more = {}) => ({
  pos: [],
  uv: [],
  edge: [],
  s: [],
  c: [],
  tint: [],
  how,
  cols,
  rows,
  ...more,
});

/**
 * 단추. 몸이 움직여도 모양이 안 휘게 단추 하나의 점은 모두 가운데 자리의 뼈를 따라간다.
 * @param spots 단추 가운데의 자리(surface.js의 point)
 * @param buttons { widthCm, color, onMm 주머니 덮개 위에 달 때 띄울 높이 }
 */
export function makeButtons(body, surface, spots, { widthCm = 1.3, color, onMm = 0 }) {
  const r = widthCm / 200,
    high = r * 0.34,
    tint = [...rgb(color), 0.5],
    hole = [...rgb(color).map((v) => v * 0.45), 0.5];
  return spots.flatMap((spot) => {
    const { p: under, right, tail, out } = surface.frame(spot, r * 1.5),
      p = move(under, [out, onMm / 1000]),
      [s, c] = body.polar(...p),
      disc = (center, radius, profile, color, sides) => {
        const part = emptyPart(sides + 1, profile.length, [2, 1]);
        for (const [far, up] of profile)
          for (let j = 0; j <= sides; j++) {
            const g = (j / sides) * 2 * Math.PI;
            part.pos.push(
              ...move(
                center,
                [right, Math.cos(g) * far * radius],
                [tail, Math.sin(g) * far * radius],
                [out, up],
              ),
            );
            part.uv.push(0, 0);
            part.edge.push(1, 9);
            part.tint.push(...color);
            part.s.push(s);
            part.c.push(c);
          }
        return part;
      },
      face = BUTTON.at(-1)[1] * high + 0.00012,
      holes = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([a, b]) =>
        disc(
          move(p, [right, a * r * 0.24], [tail, b * r * 0.24]),
          r * 0.11,
          [
            [1, face],
            [0, face],
          ],
          hole,
          6,
        ),
      );
    return [
      disc(
        p,
        r,
        BUTTON.map(([far, up]) => [far, up * high]),
        tint,
        ROUND,
      ),
      ...holes,
    ];
  });
}

/**
 * 겉에 덧댄 주머니. 몸판과 같은 옷감을 가운데 자리에 맞춰 네모로 잘라 붙인 모양이다.
 * @param pocket { atCm: 가운데 자리 [옆, 아래] 목록, widthCm, heightCm, flapCm: 덮개 길이(없으면 0), color: 다른 색 옷감일 때 }
 * @param patches 주머니마다 놓일 천 조각(place.js의 pocketPatches)
 */
export function makePockets(
  body,
  surface,
  fabric,
  thick,
  { atCm, widthCm, heightCm, flapCm = 0, color },
  patches,
) {
  /** 주머니 가운데 [x0, y0]에서 아래로 drop만큼 떨어진 곳에 w × h 크기의 천을 덧댄다 */
  const sewOn = (on, [x0, y0], drop, w, h, lift, round, belly) => {
    const n = CELLS + 1,
      part = emptyPart(n, n, [0, 1], { open: true, sewn: [frameOf(n, 1.7)] });
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        // 가장자리의 칸은 촘촘하게 두고, 모서리는 둥글게 오므린다
        const u = ease(j / CELLS) * 2 - 1,
          v = ease(i / CELLS) * 2 - 1,
          corner = v > 0 || round > 1 ? 1 - 0.14 * Math.abs(v) ** 5 : 1,
          x = (u * corner * w) / 2,
          y = drop + (v * (1 - 0.1 * Math.abs(u) ** 5) * h) / 2,
          rim = Math.min(i, j, CELLS - i, CELLS - j),
          open = i < 3 && !flapCm ? 0.0012 * (1 - Math.abs(u) ** 3) : 0, // 위쪽 입구는 조금 벌어진다
          up = rim ? lift + belly * (1 - u * u) * (1 - v * v) + open : i ? 0.0002 : lift * 0.4 + open,
          p = surface.down(...on(x, y), up),
          [s, c] = body.polar(...p);
        part.pos.push(...p);
        part.uv.push(...fabric.on(x0 + x * 100, y0 + y * 100));
        part.edge.push(rim === 0 ? 0.45 : rim === 2 ? 0.76 : 1, 9); // 안쪽 둘째 줄이 박음질이다
        part.tint.push(...(color ? [...rgb(color), 0.5] : [0, 0, 0, 0]));
        part.s.push(s);
        part.c.push(c);
      }
    return part;
  };
  return atCm.flatMap((middle, n) => {
    const [w, h, flap] = [widthCm / 100, heightCm / 100, flapCm / 100],
      lift = 0.0014 + thick * 0.45,
      base = sewOn(patches[n], middle, 0, w, h, lift, 1, 0.0016),
      top = flap / 2 - h / 2 - FLAP_OVER;
    return flap
      ? [base, sewOn(patches[n], middle, top, w * FLAP_WIDER, flap, lift * 2 + 0.0008, 2, 0.0012)]
      : [base];
  });
}
/** n×n칸 조각의 가장자리에서 far칸 안쪽을 한 바퀴 도는 길 */
function frameOf(n, far) {
  const [a, b] = [far, n - 1 - far],
    line = (from, to) => Array.from({ length: n }, (_, k) => from.map((v, i) => mix(v, to[i], k / (n - 1)))),
    corners = [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
      [a, a],
    ];
  return corners.slice(1).flatMap((to, k) => line(corners[k], to).slice(k ? 1 : 0));
}
const ease = (t) => mix(t, smooth(0, 1, clamp(t, 0, 1)), 0.6);
