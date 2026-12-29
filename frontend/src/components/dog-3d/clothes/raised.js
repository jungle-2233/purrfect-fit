// 사진에 납작하게 찍히는 부품을 도톰하게 올린다: 가죽 띠, 몰딩, 라벨, 주머니 덮개, 똑딱단추, 자수.
// 겉에는 그 자리의 상품 사진을 그대로 쓰므로 밑의 무늬와 어긋나지 않는다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { cross, minus } from "./surface.js";
import { makeTrail, pathOf, seatOf, straightAt } from "./trail.js";
import { emptyPart, move, rgb } from "./trims.js";

const ROW = 0.003; // 길이 방향으로 점을 놓는 간격(m)
const SUNK = 0.0004; // 옆면의 아래 끝을 옷감 속으로 넣는 깊이(m)
/** 옆면에서 윗면으로 넘어가는 자리마다 [옆면에서 들어온 거리(두께의 몇 배), 높이(두께의 몇 배), 그늘] */
const WALL = [
  [0, 0, 0.5],
  [0, 0.7, 0.86],
  [0.3, 1, 1.02],
];
const FLAT = 6; // 윗면을 폭 방향으로 나눈 수
const ROUND = 8; // 몰딩의 둥근 면을 나눈 수
const LIFT = 0.0015; // 딱딱한 조각을 옷 주름 위로 올리는 가장 큰 높이(m)
const INSIDE = 1.7; // 작은 조각이 밑단 밖으로 나가지 않게 남기는 길이(폭의 반의 몇 배)
const DEEP = 0.003; // 휜 겉면에 닿도록 딱딱한 조각의 옆면을 내리는 가장 큰 깊이(m)

/**
 * @param list 조각마다 {
 *   path 가운데를 지나는 길. 사진에 찍힌 자리 [둘레 -1~1, 줄 0~1]의 목록(trail.js). 세운 목은 줄을 -1(목 끝) ~ 0(목솔기)으로 적는다,
 *   at, longCm, turnDeg 길 대신 가운데 자리와 길이, 기울기(옆으로 0, 밑단 쪽으로 90)로 적는 작은 조각. hard이면 단추처럼 휘지 않는다,
 *   wideCm 폭(사진 속 사이즈에서 잰 값), thickMm 두께, puffMm 가운데가 더 솟는 높이,
 *   roundCm 네 모서리의 둥근 정도, outline [길을 따라간 몫 0~1, 폭의 몇 배]의 목록(네모가 아닐 때),
 *   shape "flat"(기본) 옆면이 있는 판 | "cord" 둥근 줄,
 *   liftMm 다른 조각 위에 놓일 때 더 띄우는 높이(주머니 덮개 위의 단추), asideCm 길에서 가는 쪽의 왼쪽으로 비켜 놓는 거리(몰딩 옆에 붙은 털),
 *   toArm 양 끝을 앞다리 구멍까지 이을지(사진의 등판 끝에서 잘린 몰딩),
 *   loop { at 길을 따라간 몫, wideCm, highMm } 고리를 감싸 솟은 자리,
 *   cut 무늬 그림에 따로 떼어 둔 사진의 이름(fabric.cuts). 없으면 그 자리의 무늬, color 사진 대신 쓰는 색,
 *   hard 가죽이나 플라스틱처럼 매끈한지, fur 털이 난 줄(fur.js), map { cols, digits } 자수처럼 모양이 복잡할 때 점마다의 높이 0~9 }
 * @param cloth surface = 몸판의 겉면, neck = 세운 목의 겉면. neckShare = 목의 둘레에서 사진의 폭이 차지하는 몫, picture = (겉면, 자리) => 무늬 그림의 [u, v]
 */
export function makeRaised(body, { surface, neck, neckShare, picture, fabric }, list) {
  return [list].flat().flatMap((piece) => {
    const {
        path,
        at,
        longCm,
        turnDeg,
        wideCm,
        thickMm = 1,
        puffMm = 0,
        roundCm = 0,
        outline,
        shape = "flat",
        loop,
        cut,
        color,
        hard = false,
        fur,
        map,
        toArm,
        asideCm = 0,
        liftMm = 0,
      } = piece,
      up = (at ?? path[0])[1] < 0,
      on = up ? neck : surface,
      /** 세운 목은 줄이 -1 ~ 0이고, 사진의 폭이 목에 다 펴지지 않는다. 사진을 쓰지 않는 조각은 적힌 자리에 그대로 둔다 */
      seen = ([turn, part]) => (up ? [color || cut ? turn : turn * neckShare, part + 1] : [turn, part]);
    if (!on) return [];
    const { scale } = fabric,
      half = (wideCm * scale) / 200,
      aside = (asideCm * scale) / 100,
      middle = at && seatOf(on, seen(at), half * INSIDE),
      trail = makeTrail(
        on,
        at ? straightAt(on, middle, (longCm * scale) / 100, turnDeg) : pathOf(on, path.map(seen)),
        half,
        { toArm, whole: Boolean(at) },
      );
    if (!trail) return [];
    const plate = at && hard && plateAt(on, middle, half, turnDeg);
    const [thick, puff, round] = [thickMm / 1000, puffMm / 1000, Math.min(half, (roundCm * scale) / 100)],
      /** 길을 따라 u인 자리의 폭의 반 */
      widthAt = (u) => {
        if (outline) return half * readLine(outline, u / trail.long);
        const d = round - Math.min(u, trail.long - u);
        return d > 0 ? half - round + Math.sqrt(Math.max(0, round * round - d * d)) : half;
      },
      rise = loop
        ? (u) => (loop.highMm / 1000) * bulge((u - loop.at * trail.long) / ((loop.wideCm * scale) / 200))
        : () => 0,
      tint = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
      made = [],
      /** 조각 하나에 점을 놓는다 */
      put = (part, u, v, high, shade) => {
        const spot = trail.spot(u, v + aside),
          over = high + liftMm / 1000,
          p = plate ? plate.put(u - trail.long / 2, v, high < 0 ? high : over) : on.down(...spot, over),
          [s, c] = body.polar(...(plate ? plate.p : p));
        part.pos.push(...p);
        part.uv.push(
          ...(cut
            ? fabric.patch(cut, u / trail.long, 0.5 - v / half / 2)
            : picture(on, toArm ? trail.spot(trail.shot(u), v + aside) : spot)),
        );
        part.edge.push(shade, 9);
        part.tint.push(...tint);
        part.s.push(clamp(s, 0, body.total));
        part.c.push(((c % COLS) + COLS) % COLS);
      },
      part = (cols, rows) => {
        const one = emptyPart(cols, rows, [hard ? 2 : 0, 1], {
          open: true,
          flip: true,
          ...(plate && { stiff: plate.p }),
          ...(fur && { fur: { mm: 4, perCm: 9, curl: 0.75, ...fur }, bald: [] }),
        });
        made.push(one);
        return one;
      };

    if (map) {
      // 자수: 점마다 높이가 적혀 있다. 0인 자리는 옷감 속에 묻힌다
      const rows = map.digits.length / map.cols,
        one = part(rows, map.cols);
      for (let j = 0; j < map.cols; j++)
        for (let i = 0; i < rows; i++) {
          const high = Number(map.digits[i * map.cols + j]) / 9;
          put(
            one,
            (j / (map.cols - 1)) * trail.long,
            (1 - (2 * i) / (rows - 1)) * half,
            high ? high * thick : -SUNK,
            high ? 1 : 0.8,
          );
        }
      return made;
    }
    if (shape === "cord") {
      const rows = Math.max(3, Math.round(trail.long / ROW)),
        one = part(ROUND + 1, rows + 1);
      for (let i = 0; i <= rows; i++) {
        const u = (i / rows) * trail.long,
          end = fur ? 1 : Math.sqrt(smooth(0, half * 1.2, Math.min(u, trail.long - u) + half * 0.2)); // 양 끝은 둥글게 오므린다
        for (let j = 0; j <= ROUND; j++) {
          const g = (1 - j / ROUND) * Math.PI;
          put(
            one,
            u,
            -Math.cos(g) * half * end,
            Math.sin(g) * thick * end - SUNK,
            mix(0.72, 1.04, Math.sin(g)),
          );
          one.bald?.push(j % ROUND && i % rows ? 0 : 0.6);
        }
      }
      return made;
    }
    // 판: 길이 방향과 폭 방향의 양 끝에 옆면이 있다
    const along = steps(trail.long, thick, Math.max(FLAT, Math.round(trail.long / ROW)), round),
      across = steps(half * 2, thick, FLAT, 0),
      one = part(across.length, along.length);
    for (const { at: u, high: a, shade: dark } of along) {
      const w = Math.max(widthAt(u), thick * 0.35);
      for (const { at, high: b, shade } of across) {
        const v = (1 - at / half) * w,
          flat = (1 - (v / half) ** 2) * (1 - (2 * (u / trail.long) - 1) ** 2);
        put(
          one,
          u,
          v,
          Math.min(a, b) ? Math.min(a, b) * thick + puff * flat + rise(u) : -SUNK,
          Math.min(shade, dark),
        );
      }
    }
    return made;
  });
}

/**
 * 휘지 않는 작은 조각(단추)이 놓이는 평평한 면. 옷 주름을 따라 휘면 단추가 구겨져 보인다.
 * @param half 조각의 반지름(m). 이만큼 둘레를 보고 기울기와 높이를 정한다
 * @returns p = 가운데, put(u, v, n) => 옆으로 u, 왼쪽으로 v, 겉으로 n인 자리. n이 음수면 휜 겉면에 닿을 때까지 내린다
 */
function plateAt(on, spot, half, turnDeg = 0) {
  const { p, right, tail, out } = on.frame(spot, half),
    [cos, sin] = [Math.cos, Math.sin].map((f) => f((turnDeg * Math.PI) / 180)),
    along = right.map((v, k) => v * cos + tail[k] * sin),
    left = cross(out, along),
    /** 둘레의 겉면이 평평한 면에서 올라온 높이 */
    rim = [along, left].flatMap((dir) =>
      [1, -1].map((way) => {
        const to = on.go(
          spot,
          dir.map((v) => v * way),
          half,
        );
        return minus(on.down(...to), p).reduce((sum, v, k) => sum + v * out[k], 0);
      }),
    ),
    lift = clamp(Math.max(...rim), 0, LIFT),
    low = clamp(Math.min(...rim), -DEEP, 0);
  return { p, put: (u, v, n) => move(p, [along, u], [left, v], [out, n < 0 ? low + n : lift + n]) };
}

/** 0 ~ long을 나눈 자리들. 양 끝에는 옆면이 있고, 모서리가 둥글면 그 자리를 촘촘히 나눈다 */
function steps(long, thick, count, round) {
  const wall = WALL.map(([inset, high, shade]) => ({ at: Math.min(inset * thick, long * 0.2), high, shade })),
    from = wall.at(-1).at,
    inner = Array.from({ length: count - 1 }, (_, k) => {
      const t = (k + 1) / count,
        even = t * long,
        // 둥근 끝에서는 원을 고르게 도는 자리에 놓는다
        curved = (long / 2) * (1 - Math.cos(t * Math.PI));
      return {
        at: clamp(mix(even, curved, Math.min(1, (4 * round) / long)), from, long - from),
        high: 1,
        shade: 1,
      };
    });
  return [...wall, ...inner, ...wall.toReversed().map((one) => ({ ...one, at: long - one.at }))];
}

/** 고리의 막대를 감싸 넘어가는 띠의 옆모습. t = 가운데 0, 끝 ±1 */
const bulge = (t) => (Math.abs(t) < 1 ? Math.sqrt(1 - t * t) * smooth(0, 0.35, 1 - Math.abs(t)) : 0);

/** [자리, 값]의 목록에서 자리 t의 값을 읽는다 */
function readLine(list, t) {
  const k = list.findIndex(([at], n) => n && (at >= t || n === list.length - 1)),
    [[a, from], [b, to]] = [list[k - 1], list[k]];
  return mix(from, to, clamp((t - a) / (b - a || 1), 0, 1));
}
