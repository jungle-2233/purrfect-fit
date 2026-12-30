// 끈과 버클: 웨빙 끈, 눌러서 푸는 플라스틱 버클, 길이를 조절하는 네모 고리. 어디에나 놓을 수 있게 자리는 함수로 받는다.
import { clamp, COLS, mix, smooth } from "./grid.js";
import { curve, dye, makeSolids, roundRect } from "./solid.js";
import { cross, minus, unit } from "./surface.js";
import { makeTrail, pathOf } from "./trail.js";
import { move } from "./trims.js";
import { RIB, webbing } from "./webbing.js";

const SHIFT = 7; // 앞다리 구멍을 비켜 옮길 수 있는 거리(cm)
const LONG_RIB = 0.0022; // 몸을 도는 긴 끈의 골. 점이 너무 많아져 입히는 시간이 늘지 않게 넓게 잡는다(m)
const REACH = 0.006; // 끈의 방향을 재는 폭(m)
const INSIDE = 0.004; // 끈의 옆은 밑단에서 이만큼(m) 안쪽에 놓는다
const BEND = 0.22; // 버클의 끝이 가운데보다 내려가는 높이의 한계(버클 길이 절반의 몇 배). 곧은 버클은 작은 강아지의 둥근 배에서 끝이 들뜬다

/**
 * 옷 겉면에 끈과 버클을 단다.
 * @param straps 끈마다 {
 *   path 휘어서 지나가는 끈이 사진에 찍힌 길(trail.js). 있으면 아래의 자리, 방향, 길이는 안 적는다. 버클의 atCm은 길의 가운데에서 잰다,
 *   atTurn 사진에 찍힌 자리(surface.js의 seek), 또는 on "back"(기본) | "belly", atCm [옆, 목솔기에서 아래] 또는 atShare [옆 cm, 아래로 간 몫 0~1. 배 쪽은 배 끝이 1],
 *   turnDeg 끈의 방향. 0 = 몸을 옆으로 두름, 90 = 목에서 밑단 쪽,
 *   widthCm 끈의 폭, lengthCm 끈의 길이(숫자, 또는 자리에서 양쪽으로 [뒤, 앞]) 또는 lengthShare 등 길이의 몇 배, color 끈의 색,
 *   buckles [{ kind "release"(기본) 눌러 푸는 버클 | "slide" 조절 고리 | "keeper" 겹친 끈을 잡는 띠, atCm 끈을 따라간 자리(또는 along 등 길이의 몇 배), color, metal, flip }],
 *   ends "sewn"(기본) 옷에 박은 끝 | "under" 옷 솔기 밑으로 들어간 끝 }
 */
export function makeStraps(body, { surface, lens, thick }, straps) {
  return [straps].flat().flatMap((strap) => {
    if (strap.path) return strapAlong(body, surface, thick, strap);
    const tall = lens[COLS / 2] * 100,
      { turnDeg = 0, widthCm = 2, lengthShare, lengthCm = lengthShare ? lengthShare * tall : 12 } = strap,
      [back, ahead] = (Array.isArray(lengthCm) ? lengthCm.map(Math.abs) : [lengthCm / 2, lengthCm / 2]).map((cm) => cm / 100),
      [c, s] = [Math.cos, Math.sin].map((f) => f((turnDeg * Math.PI) / 180)),
      far = Math.max(back, ahead),
      wide = widthCm / 200 + 0.004,
      /** 적힌 자리에서 아래로 cm만큼 옮겨 놓은 끈. span = 천이 있어서 놓을 수 있는 구간(m) */
      lay = (cm) => {
        const middle = surface.seek(strap, 0, cm / 100),
          sheet = surface.patch(middle, Math.abs(c) * far + Math.abs(s) * wide, Math.abs(s) * far + Math.abs(c) * wide),
          half = (Math.abs(c) * widthCm) / 200 + INSIDE,
          /** 끈의 폭까지 천 안에 드는지. 배 쪽 밑단은 옆으로 갈수록 올라와서, 가운데 선만 보면 끈이 밑단 밖으로 삐져나온다 */
          fits = (spot) => onCloth(surface, spot) && surface.room(spot) > half,
          reach = (long, way) => {
            let u = 0;
            while (u < long && fits(sheet((u + 0.006) * way * c, (u + 0.006) * way * s))) u += 0.002;
            return Math.min(u, long) * way;
          },
          span = surface.room(middle) > half ? [reach(back, -1), reach(ahead, 1)] : [0, 0];
        return { sheet, span, long: span[1] - span[0] };
      },
      { sheet, span, long } = settle(lay, back + ahead),
      /** 끈을 따라 u(m), 옆으로 v(m)인 옷 겉면의 점 */
      ground = (u, v) => surface.down(...sheet(u * c - v * s, u * s + v * c), 0),
      buckles = (strap.buckles ?? [{}]).map((one) => (one.along === undefined ? one : { ...one, atCm: one.along * tall })).filter(({ atCm: at = 0 }) => at / 100 > span[0] && at / 100 < span[1]),
      bind = follower(body);
    return long < 0.02 ? [] : strapOn(ground, bind, { ...strap, buckles, spanM: span, liftM: thick * 0.15 });
  });
}

/** 점이 몸의 어느 자리를 따라 움직일지 조각에 적는다 */
const follower = (body) => (part, p) => {
  const [s, c] = body.polar(...p);
  part.s.push(clamp(s, 0, body.total));
  part.c.push(c % COLS);
};

/** 사진에 찍힌 길을 따라 휘어서 지나가는 끈 */
function strapAlong(body, surface, thick, strap) {
  const trail = makeTrail(surface, pathOf(surface, strap.path), (strap.widthCm ?? 2) / 200);
  if (!trail) return [];
  const { long, spot } = trail;
  return strapOn((u, v) => surface.down(...spot(u + long / 2, -v)), follower(body), { buckles: [], ...strap, spanM: [-long / 2, long / 2], liftM: thick * 0.15, rib: LONG_RIB });
}

/** 앞다리 구멍이나 밑단에 걸린 끈은 비켜서 앞뒤로 옮긴다. 강아지마다 구멍과 밑단의 자리가 달라서 적힌 자리에 다 못 놓일 때가 있다 */
function settle(lay, goal) {
  let best = lay(0);
  for (let cm = 0.5; cm <= SHIFT && best.long < goal * 0.95; cm += 0.5)
    for (const way of [cm, -cm]) {
      const next = lay(way);
      if (next.long > best.long + 0.005) best = next;
    }
  return best;
}

/**
 * 끈 하나와 거기에 꿴 버클. 옷 겉면이 아닌 곳(어깨끈 등)에도 쓴다.
 * @param ground (u, v) => 끈이 놓이는 면의 점. u = 끈을 따라, v = 옆으로(m)
 * @param bind (조각, 점) => 따라갈 뼈를 조각에 적는다
 * @param strap makeStraps의 끈 하나 + { spanM: [시작 u, 끝 u], liftM 면에서 띄울 높이, bare 끈은 이미 있고 버클만 달 때 true }
 */
export function strapOn(ground, bind, strap) {
  const { widthCm = 2, color = "#2b2b2e", buckles = [{}], spanM: [from, to], liftM = 0, ends = "sewn", bare = false, rib = RIB, print } = strap,
    w = widthCm / 100,
    { over, facing } = tighten(ground, from, to, w),
    made = [],
    seats = buckles.map((buckle) => {
      const { kind = "release", atCm = 0, flip = false } = buckle,
        u = atCm / 100,
        half = KINDS[kind].half * w,
        frame = seat(over, facing, u, half, w, liftM),
        way = flip ? -1 : 1,
        tools = makeSolids({ ...frame, along: frame.along.map((v) => v * way), across: frame.across.map((v) => v * way) }, bind);
      KINDS[kind].make(tools, w, buckle, color);
      made.push(...tools.parts);
      return { u, half, frame, kind, way };
    });
  if (bare) return made;
  /** 끈의 가운데 선에서 옆으로 v, 면 위로 n인 자리. 버클 가까이에서는 버클에 꿰인 높이로 간다 */
  const spot = (u, v, n) => {
    let p = move(over(u, v), [facing(u), liftM + n]);
    for (const { u: u0, half, frame, kind, way } of seats) {
      const d = Math.abs(u - u0),
        near = 1 - smooth(half, half + 0.6 * w, d);
      if (near <= 0) continue;
      const rise = KINDS[kind].path(((u - u0) * way) / w) * w,
        q = move(frame.p, [frame.along, u - u0], [frame.across, v], [frame.out, rise + n - frame.bend * (u - u0) ** 2]);
      p = p.map((a, k) => mix(a, q[k], near));
    }
    return p;
  };
  // 버클의 몸통 속으로 들어간 끈은 그리지 않는다
  const cuts = seats
    .filter(({ kind }) => kind === "release")
    .map(({ u, way }) => RELEASE.hidden.map((t) => u + t * w * way).sort((a, b) => a - b))
    .sort((a, b) => a[0] - b[0]);
  let start = from;
  for (const [a, b] of [...cuts, [to, to]]) {
    if (a - start > RIB * 4) made.push(webbing(spot, bind, start, a, w, color, { sewn: ends === "sewn", from, to, layer: 0, rib, print }));
    start = b;
  }
  // 버클에 꿰어 되돌아온 끈의 끝: 한 겹 더 놓이고 네모로 박혀 있다
  for (const { u, half, kind, way } of seats) {
    if (kind === "keeper") continue;
    const long = Math.min(1.5 * w, 0.03),
      side = way * (kind === "slide" ? -1 : 1),
      [a, b] = [u + side * half * 0.96, u + side * (half + long)].sort((p, q) => p - q),
      free = a >= from + RIB && b <= to - RIB && seats.every((other) => other.u === u || Math.min(Math.abs(other.u - a), Math.abs(other.u - b)) > other.half);
    if (free) made.push(webbing(spot, bind, a, b, w * 0.985, color, { layer: 1, tail: side, from, to, print }));
  }
  return made;
}

/** 팽팽한 끈은 옷이 오목한 곳을 건너간다. over(u, v) = 끈이 지나는 점, facing(u) = 겉을 보는 방향 */
function tighten(ground, from, to, w) {
  const N = Math.max(8, Math.round((to - from) / 0.004)),
    at = (k) => mix(from, to, k / N),
    line = Array.from({ length: N + 1 }, (_, k) => [-0.5, 0, 0.5].map((v) => ground(at(k), v * w))),
    out = line.map((_, k) => {
      const way = minus(ground(at(k) + REACH, 0), ground(at(k) - REACH, 0)),
        side = minus(line[k][2], line[k][0]);
      return unit(cross(side, way));
    }),
    smoothOut = out.map((_, k) =>
      unit([0, 1, 2].map((a) => [-2, -1, 0, 1, 2].reduce((sum, d) => sum + (out[k + d] ?? out[k])[a], 0))),
    ),
    lifts = new Float32Array(N + 1);
  // 양옆을 이은 선보다 낮은 점은 그 선까지 올린다
  for (let n = 0; n < 60; n++)
    for (let k = 1; k < N; k++) {
      const p = move(line[k][1], [smoothOut[k], lifts[k]]),
        [a, b] = [k - 1, k + 1].map((q) => move(line[q][1], [smoothOut[q], lifts[q]])),
        low = dot(minus(a.map((v, i) => (v + b[i]) / 2), p), smoothOut[k]);
      if (low > 0) lifts[k] = Math.min(0.008, lifts[k] + low * 0.9);
    }
  const read = (list, u) => {
    const t = clamp(((u - from) / (to - from)) * N, 0, N - 1e-6),
      k = t | 0;
    return [list[k], list[k + 1], t - k];
  };
  const facing = (u) => {
    const [a, b, t] = read(smoothOut, u);
    return unit(a.map((v, i) => mix(v, b[i], t)));
  };
  return {
    facing,
    /** 끈은 천과 달리 옆으로 늘어나지 않는다. 가운데 선에서 직각으로 v만큼 가고, 높이만 옷에 맞춘다 */
    over(u, v) {
      const [a, b, t] = read(lifts, u),
        out = facing(u),
        middle = ground(u, 0),
        way = minus(ground(Math.min(to, u + REACH), 0), ground(Math.max(from, u - REACH), 0)),
        side = unit(cross(way, out)),
        high = v ? dot(minus(ground(u, v), middle), out) : 0;
      return move(middle, [side, v], [out, high + mix(a, b, t)]);
    },
  };
}

/** 딱딱한 부품이 앉는 자리: 둥근 몸에서는 부품도 조금 휘어 붙고(BEND), 부품 밑의 옷이 뚫고 나오지 않을 만큼 띄운다 */
function seat(over, facing, u, half, w, lift) {
  const p = over(u, 0),
    rough = unit(minus(over(u + half, 0), over(u - half, 0))),
    out0 = facing(u),
    out = unit(out0.map((v, k) => v - rough[k] * dot(out0, rough))),
    across = cross(rough, out),
    sag = -dot(minus(over(u + half, 0), p), out), // 부품의 끝에서 옷이 가운데보다 내려간 높이
    bend = clamp(sag, 0, half * BEND) / (half * half);
  let high = 0;
  for (const a of [-1, -0.5, 0, 0.5, 1])
    for (const b of [-0.6, 0, 0.6]) high = Math.max(high, dot(minus(over(u + a * half, b * w), p), out) + bend * (a * half) ** 2);
  return { p: move(p, [out, high + lift]), along: rough, across, out, bend };
}

// 눌러서 푸는 버클. 길이는 모두 끈 폭 w의 몇 배로 적는다. 암놈(-u 쪽)의 속으로 수놈(+u 쪽)의 갈퀴 두 개가 들어가 옆 홈으로 배를 내민다
const RELEASE = {
  half: 1.28,
  hidden: [-0.88, 0.62], // 끈이 버클 속에 있는 구간
  /** 꿰인 끈의 높이. 틀 밑으로 들어가 가운데 막대를 넘는다 */
  path: (t) => 0.05 + 0.1 * Math.exp(-(((Math.abs(t + 0.13) - 0.95) / 0.13) ** 2)),
};
function release({ slab, frame, rod }, w, { color, metal }, strapColor) {
  const tone = color ?? metal ?? strapColor,
    k = (list) => list.map(([u, v]) => [u * w, v * w]),
    H = Math.max(0.0034, w * 0.23),
    main = dye(tone),
    dark = dye(tone, 0.8),
    mirror = (list) => [...list, ...list.toReversed().map(([u, v]) => [u, -v])];
  // 1. 암놈의 몸통: 옆이 활처럼 파여 갈퀴를 누를 수 있다
  slab(
    curve(
      k(
        mirror([
          [0.14, 0.2],
          [0.13, 0.56],
          [0.0, 0.62],
          [-0.12, 0.55],
          [-0.26, 0.4],
          [-0.46, 0.36],
          [-0.66, 0.44],
          [-0.78, 0.6],
          [-0.88, 0.62],
          [-0.92, 0.5],
          [-0.92, 0.2],
        ]),
      ),
      4,
    ),
    0,
    H,
    main,
    { soft: H * 0.28, crown: H * 0.1, middle: [-0.39 * w, 0] },
  );
  // 몸통 윗면의 낮은 턱
  slab(k(roundRect(-0.36, 0, 0.62, 0.36, 0.12)), H * 0.9, H * 1.17, main, { soft: H * 0.12, crown: H * 0.02 });
  // 2. 홈으로 나온 갈퀴의 배. 미끄러지지 않게 줄이 나 있다
  for (const side of [1, -1]) {
    slab(
      curve(
        k(
          turned(side, [
            [0.02, 0.38],
            [-0.02, 0.55],
            [-0.18, 0.605],
            [-0.42, 0.62],
            [-0.62, 0.6],
            [-0.78, 0.52],
            [-0.74, 0.36],
            [-0.4, 0.3],
          ]),
        ),
        4,
      ),
      H * 0.14,
      H * 0.76,
      dark,
      { soft: H * 0.18, crown: 0 },
    );
    for (const u of [-0.24, -0.33, -0.42, -0.51, -0.6])
      rod([u * w, 0.618 * side * w, H * 0.2], [u * w, 0.618 * side * w, H * 0.74], w * 0.017, dark);
  }
  // 3. 암놈의 끈 구멍
  frame([-1.08 * w, 0], [0.46 * w, 1.24 * w], [0.27 * w, 1.0 * w], 0, H * 0.92, main, { round: 0.13 * w, soft: H * 0.24 });
  rod([-1.08 * w, -0.53 * w, H * 0.42], [-1.08 * w, 0.53 * w, H * 0.42], H * 0.2, main);
  // 4. 수놈의 어깨와 끈 구멍. 몸통과의 사이에 가는 틈이 보인다
  slab(k(roundRect(0.31, 0, 0.29, 1.26, 0.09)), 0, H * 0.95, main, { soft: H * 0.24, crown: H * 0.04 });
  frame([0.82 * w, 0], [0.76 * w, 1.26 * w], [0.54 * w, 1.0 * w], 0, H * 0.95, main, { round: 0.13 * w, soft: H * 0.24 });
  rod([0.82 * w, -0.53 * w, H * 0.42], [0.82 * w, 0.53 * w, H * 0.42], H * 0.22, main);
}

// 길이를 조절하는 네모 고리. 끈이 틀 밑으로 들어와 가운데 막대를 넘는다
const SLIDE = { half: 0.55, path: (t) => 0.04 + 0.13 * Math.exp(-((t / 0.17) ** 2)) };
function slide({ frame, rod }, w, { color, metal }, strapColor) {
  const tint = dye(color ?? metal ?? strapColor),
    H = metal ? Math.max(0.0018, w * 0.11) : Math.max(0.0026, w * 0.17);
  frame([0, 0], [1.0 * w, 1.3 * w], [0.7 * w, 1.02 * w], w * 0.02, w * 0.02 + H, tint, { round: 0.14 * w, soft: H * 0.32 });
  rod([0, -0.56 * w, H * 0.45], [0, 0.56 * w, H * 0.45], H * 0.24, tint);
}

// 겹친 끈을 모아 잡는 납작한 띠. 끈은 그 밑을 지난다
const KEEPER = { half: 0.24, path: () => 0 };
function keeper({ slab }, w, { color }, strapColor) {
  slab(roundRect(0, 0, 0.42 * w, 1.14 * w, 0.06 * w), 0, 0.0014 + w * 0.09, dye(color ?? strapColor), { soft: w * 0.05, crown: 0 });
}

const KINDS = {
  release: { ...RELEASE, make: release },
  slide: { ...SLIDE, make: slide },
  keeper: { ...KEEPER, make: keeper },
};

/** 테두리를 반대쪽(side = -1)으로 뒤집는다. 도는 방향은 그대로 둔다 */
const turned = (side, list) => (side > 0 ? list : list.toReversed().map(([u, v]) => [u, -v]));
/** 자리에 천이 있는지. 배 가운데를 넘어 반대쪽으로 간 자리도 본다 */
export const onCloth = (surface, [c, y]) => surface.covers([((c % COLS) + COLS) % COLS, y]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
