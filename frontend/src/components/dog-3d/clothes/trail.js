// 사진에 찍힌 점들을 지나는 길. 끈, 몰딩, 가죽 띠처럼 휘어서 지나가는 부품을 이 길을 따라 놓는다.
import { clamp, COLS, mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";

const FINE = 10; // 점과 점 사이를 나눠 보는 수
const EVERY = 0.004; // 길을 따라 방향을 재는 간격(m)
const STEP = 0.003; // 앞다리 구멍까지 이어 갈 때의 걸음(m)
const ARM_FAR = 0.1; // 구멍을 찾아 이어 가는 가장 먼 거리(m). 그 안에 없으면 사진에 찍힌 데까지만 놓는다

/** 사진의 자리를 겉면에서 찾는다. 둘레가 1을 넘으면 배 가운데를 지나 반대쪽으로 간 자리다 */
function find(surface, [turn, part]) {
  if (Math.abs(turn) <= 1) return surface.seek({ atTurn: [turn, part] });
  const side = Math.sign(turn),
    [c, y] = surface.seek({ atTurn: [turn - 2 * side, part] });
  return [c + side * COLS, y];
}

/** 사진에 찍힌 점들([둘레 -1~1, 줄 0~1]의 목록)을 겉면에서 찾는다. 두 점이면 곧은 길이다 */
export const pathOf = (surface, points) => points.map((point) => find(surface, point));

/** 작은 조각의 가운데가 놓일 자리. 배 쪽 밑단이 사진보다 짧은 강아지에서는 밑단 위로 keep(m)만큼 올린다 */
export function seatOf(surface, at, keep) {
  const [c, y] = find(surface, at),
    on = [((c % COLS) + COLS) % COLS, y];
  return [on[0], Math.max(0, Math.min(y, y + surface.room(on) - keep))];
}

/** 겉면의 자리 on에 가운데를 두고 옆으로 long(m)만큼 곧게 놓은 길. 단추처럼 작은 조각은 이렇게 놓아야 줄이 기운 자리에서도 일그러지지 않는다 */
export function straightAt(surface, on, long, turnDeg = 0) {
  const { right, tail } = surface.frame(on),
    [cos, sin] = [Math.cos, Math.sin].map((f) => f((turnDeg * Math.PI) / 180)),
    dir = right.map((v, k) => v * cos + tail[k] * sin);
  return [-0.5, 0, 0.5].map((t) => surface.go(on, dir, t * long));
}

/** 자리에 천이 있는지. 배 가운데를 넘은 칸은 한 바퀴를 되돌려 본다 */
const covered = (surface, [c, y]) => surface.covers([((c % COLS) + COLS) % COLS, y]);

/** 길의 끝을 가던 쪽으로 앞다리 구멍까지 잇는다. 사진의 등판 끝에서 잘린 몰딩에 쓴다 */
function reachArm(surface, way) {
  let [before, spot] = way.slice(-2);
  const more = [];
  for (let gone = 0; gone < ARM_FAR; gone += STEP) {
    const next = surface.go(spot, unit(minus(surface.down(...spot), surface.down(...before))), STEP);
    if (surface.room(next) < STEP) return way;
    if (!covered(surface, next)) return [...way, ...more];
    more.push(next);
    [before, spot] = [spot, next];
  }
  return way;
}

/**
 * @param knots 길이 지나는 자리들(pathOf, straightAt)
 * @param half 길의 폭의 반(m)
 * @param toArm 양 끝을 앞다리 구멍까지 이을지, whole = 단추처럼 작아서 구멍에 조금 걸쳐도 자르지 않을지
 * @returns 천이 없는 자리(앞다리 구멍)뿐이면 null. shot(u) = 사진에 찍힌 부분의 u(더 이어 간 자리는 되돌아와 읽는다), long = 길의 길이(m), spot(u, v) => 시작에서 길을 따라 u, 가는 쪽의 왼쪽으로 v(m)인 자리
 */
export function makeTrail(surface, knots, half, { toArm = false, whole = false } = {}) {
  const fine = knots.slice(1).flatMap((to, i) => {
      const from = knots[i],
        [before, after] = [
          knots[i - 1] ?? from.map((v, k) => 2 * v - to[k]),
          knots[i + 2] ?? to.map((v, k) => 2 * v - from[k]),
        ];
      return Array.from({ length: FINE }, (_, n) => {
        const t = (n + 1) / FINE;
        return from.map(
          (b, k) =>
            b +
            0.5 *
              t *
              (to[k] -
                before[k] +
                t *
                  (2 * before[k] -
                    5 * b +
                    4 * to[k] -
                    after[k] +
                    t * (3 * (b - to[k]) + after[k] - before[k]))),
        );
      });
    }),
    drawn = [knots[0], ...fine],
    on = drawn.map((spot) => covered(surface, spot));
  if (on.filter(Boolean).length < 2) return null;
  // 몸이 다른 강아지에서 앞다리 구멍에 걸치는 끝은 잘라 낸다
  const shot = whole ? drawn : drawn.slice(on.indexOf(true), on.lastIndexOf(true) + 1),
    head = toArm ? reachArm(surface, shot.toReversed()).toReversed() : shot,
    way = toArm ? reachArm(surface, head) : shot,
    seen = way.map((spot) => surface.down(...spot)),
    far = [0];
  for (let k = 1; k < seen.length; k++) far.push(far[k - 1] + Math.hypot(...minus(seen[k], seen[k - 1])));
  const long = far.at(-1),
    [first, last] = [far[head.length - shot.length], far[head.length - 1]],
    N = Math.max(2, Math.round(long / EVERY)),
    line = Array.from({ length: N + 1 }, (_, n) => {
      let k = 1;
      while (k < far.length - 1 && far[k] < (n / N) * long) k++;
      const t = ((n / N) * long - far[k - 1]) / (far[k] - far[k - 1] || 1);
      return way[k - 1].map((v, i) => mix(v, way[k][i], t));
    }),
    points3 = line.map((spot) => surface.down(...spot)),
    /** 길의 양옆으로 half만큼 갈 때 옮겨 가는 거리. 옷 주름마다 폭이 울렁이지 않게 앞뒤와 고르게 한다 */
    sides = even(
      line.map((spot, n) => {
        const { out } = surface.frame(spot, 0.006),
          ahead = unit(minus(points3[Math.min(N, n + 1)], points3[Math.max(0, n - 1)])),
          left = unit(cross(out, ahead));
        return [-1, 1].map((w) =>
          minus(
            surface.go(
              spot,
              left.map((v) => v * w),
              half,
            ),
            spot,
          ),
        );
      }),
    );
  return {
    long,
    shot: (u) => clamp(u < first ? 2 * first - u : u > last ? 2 * last - u : u, first, last),
    spot(u, v = 0) {
      const at = clamp((u / long) * N, 0, N - 1e-6),
        n = at | 0,
        t = at - n,
        share = Math.abs(v) / half,
        aside = v < 0 ? 0 : 1;
      return [0, 1].map((k) => {
        const here = mix(line[n][k], line[n + 1][k], t);
        return here + mix(sides[n][aside][k], sides[n + 1][aside][k], t) * share;
      });
    },
  };
}

/** 양옆으로 간 거리들을 앞뒤 자리와 평균한다 */
function even(sides) {
  const REACH = 4,
    last = sides.length - 1;
  return sides.map((_, n) =>
    [0, 1].map((w) =>
      [0, 1].map((k) => {
        let sum = 0;
        for (let d = -REACH; d <= REACH; d++)
          sum += sides[clamp(n + d, 0, last)][w][k] * (REACH + 1 - Math.abs(d));
        return sum / (REACH + 1) ** 2;
      }),
    ),
  );
}
