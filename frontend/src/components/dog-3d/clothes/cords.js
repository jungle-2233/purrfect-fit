// 조임끈: 금속 구멍(아일릿)에서 나온 고무줄 고리를 스토퍼로 조여 늘어뜨린 것. 목, 소매 끝, 밑단에 단다.
import { COLS } from "./grid.js";
import { cross, unit } from "./surface.js";
import { emptyPart, move, rgb } from "./trims.js";

const SIDES = 8;
const CORD = 0.0011; // 끈의 반지름(m)
const DROP = 0.021; // 구멍에서 스토퍼까지
const STOPPER = [
  [0, 0],
  [0.8, 0],
  [1, 0.08],
  [1, 0.62],
  [0.86, 0.72],
  [0.6, 0.74],
  [0.6, 0.94],
  [0.46, 1],
  [0, 1],
]; // 스토퍼의 옆모습 [굵기, 길이]. 끝에 누르는 단추가 있다
const EYELET = [
  [1.9, 0],
  [1.9, 0.5],
  [1.5, 1],
  [1.05, 0.8],
  [0.95, 0.1],
]; // 아일릿의 옆모습 [가운데에서의 거리, 높이]

/**
 * @param cords { at: "neck", "cuff", "hem" 가운데 있는 자리들, color 끈과 스토퍼 색, metalColor 아일릿 색 }
 * @param cloth surface = 옷 겉면(surface.js), lens = 칸마다의 길이, sleeves = 소매들(sleeve.js)
 */
export function makeCords(body, { at = ["neck"], color = "#1b1b1d", metalColor = "#b9bab8" }, cloth) {
  const { surface, lens, sleeves = [] } = cloth,
    S = Math.min(1.1, Math.max(0.7, body.scale)) * 0.88,
    dark = [...rgb(color), 0.5],
    metal = [...rgb(metalColor), 0.5],
    made = [];
  /** 겉면의 한 자리에 단다. frame = 자리와 방향, bind = 따라갈 뼈 */
  const hang = ({ p, out }, bind) => {
    // 끈은 땅 쪽으로 늘어진다. 옷이 땅을 보는 곳에서는 그대로 매달린다
    const lean = -out[1],
      down = lean > 0.8 ? [0, -1, 0] : unit([0, 1, 2].map((k) => (k === 1 ? -1 : 0) - out[k] * lean)),
      side = unit(cross(out, down)),
      put = (part, q) => {
        part.pos.push(...q);
        part.uv.push(0, 0);
        part.edge.push(1, 9);
        bind(part);
      };
    /** 돌려 깎은 모양 */
    const lathe = (center, axis, a, r, long, profile, tint) => {
      const b = cross(axis, a),
        part = emptyPart(SIDES * 2 + 1, profile.length, [2, 1]);
      for (const [far, up] of profile)
        for (let j = 0; j <= SIDES * 2; j++) {
          const g = (j / SIDES) * Math.PI;
          put(part, move(center, [axis, up * long], [a, Math.cos(g) * far * r], [b, Math.sin(g) * far * r]));
          part.tint.push(...tint);
        }
      made.push(part);
    };
    /** 점들을 잇는 끈 */
    const rope = (points) => {
      const part = emptyPart(SIDES + 1, points.length, [2, 1]);
      points.forEach((q, i) => {
        const way = unit(
            points[Math.min(i + 1, points.length - 1)].map((v, k) => v - points[Math.max(i - 1, 0)][k]),
          ),
          a = unit(cross(way, out)),
          b = cross(way, a);
        for (let j = 0; j <= SIDES; j++) {
          const g = (j / SIDES) * 2 * Math.PI;
          put(part, move(q, [a, Math.cos(g) * CORD * S], [b, Math.sin(g) * CORD * S]));
          part.tint.push(...dark);
        }
      });
      made.push(part);
    };
    lathe(p, out, side, 0.0021 * S, 0.0011 * S, EYELET, metal);
    const drop = DROP * S,
      arc = (t, x) =>
        move(p, [down, drop * t], [side, x], [out, 0.0012 + 0.0032 * Math.sin(Math.min(1, t * 1.6) * 2.2)]),
      steps = [0, 0.12, 0.3, 0.5, 0.75, 1];
    for (const x of [-1, 1])
      rope(steps.map((t) => arc(t, x * 0.0016 * S * Math.sin(Math.min(1, t * 2) * 1.6))));
    // 스토퍼 아래로 남은 고리
    const low = arc(1, 0),
      loop = Array.from({ length: 11 }, (_, k) => {
        const g = (k / 10) * Math.PI;
        return move(low, [down, 0.011 * S + Math.sin(g) * 0.011 * S], [side, Math.cos(g) * 0.0026 * S]);
      });
    rope(loop);
    lathe(move(low, [out, 0.0006]), down, side, 0.0046 * S, 0.0135 * S, STOPPER, dark);
  };
  /** 몸판의 자리. 부품이 휘지 않게 모든 점이 가운데 자리의 뼈를 따라간다 */
  const onBody = (x, y) => {
    const f = surface.frame(surface.point(x, y), 0.006),
      [s, c] = body.polar(...f.p);
    hang(f, (part) => {
      part.s.push(s);
      part.c.push(((c % COLS) + COLS) % COLS);
    });
  };
  for (const side of [-1, 1]) {
    if (at.includes("neck")) onBody(side * cloth.wants[0] * 0.36, 0.012 * S);
    if (at.includes("hem")) {
      const x = side * cloth.wants[cloth.rows - 1] * 0.2,
        c = Math.round(COLS / 2 + (x / cloth.wants[cloth.rows - 1]) * COLS);
      onBody(x, lens[c] - 0.007 * S);
    }
  }
  if (at.includes("cuff"))
    for (const { cuff, parts } of sleeves) {
      const last = parts.at(-1),
        mid = [0, 1, 2].map((k) => cuff.reduce((a, q) => a + q[k], 0) / cuff.length),
        // 소매 바깥쪽에서 조금 뒤
        way = unit([Math.sign(mid[0]), 0, -0.75]);
      let best = 0;
      cuff.forEach((q, e) => {
        const d = (e) => (cuff[e][0] - mid[0]) * way[0] + (cuff[e][2] - mid[2]) * way[2];
        if (d(e) > d(best)) best = e;
      });
      const out = unit([cuff[best][0] - mid[0], 0, cuff[best][2] - mid[2]]),
        bind = last.binds[(last.rows - 3) * last.cols + best],
        p = cuff[best].map((v, k) => v + (k === 1 ? 0.005 * S : 0) + out[k] * 0.0008);
      hang({ p, out }, (part) => (part.binds ??= []).push(bind));
    }
  return made;
}
