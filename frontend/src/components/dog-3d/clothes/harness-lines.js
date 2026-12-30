// 하네스의 끈이 지나는 길. 목을 두르는 끈, 앞다리 뒤를 두르는 가슴 끈, 등과 가슴 밑의 곧은 끈을 몸 겉면에서 찾는다.
import { clamp, COLS, mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";

const TOP = COLS / 2; // 등 가운데 칸
const HALF = 80; // 고리의 반 바퀴를 나눈 수
const ROUGH = 20; // 끈을 팽팽하게 당길 때 반 바퀴를 나눈 수
const PULLS = 700; // 팽팽하게 당기는 횟수
const NECK_AHEAD = 0.004; // 목 끈의 등 쪽은 목이 시작되는 자리보다 이만큼 앞에 놓인다(m)
const BEHIND_LEG = 0.012; // 가슴 끈은 앞다리에서 이만큼 뒤에 놓인다(m)
const LEAN = 0.05; // 가슴 끈의 등 쪽이 배 쪽보다 앞뒤로 어긋날 수 있는 거리(m)
const VEE = 0.012; // 목 끈이 V자로 모이는 정도(m)
const REACH = 0.004; // 끈이 가는 방향을 재는 폭(m)

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 털을 squash만큼 누른 몸의 겉. at(s, c, 더 띄울 높이) => 점, on(점, 높이) => 그 점 바로 밑의 겉 */
export function skinOf(body, squash) {
  const at = (s, c, up = 0) => body.place(s, c, body.read(body.R, s, c) + body.lay(s, c, squash) + up),
    on = (p, up = 0) => {
      const [s, c] = body.polar(...p);
      return at(clamp(s, 0, body.total), c, up);
    };
  /** 점을 겉으로 up만큼 띄운다. 이미 몸에서 떠 있으면 그 자리에서 띄운다 */
  const above = (p, up = 0) => {
    const [s, c, r] = body.polar(...p),
      row = clamp(s, 0, body.total),
      skin = body.read(body.R, row, c) + body.lay(row, c, squash);
    if (!up && r >= skin) return p;
    return body.place(row, c, Math.max(r, skin) + up);
  };
  return { at, on, above, seat: (p) => body.polar(...p).slice(0, 2) };
}

/** 등 가운데(또는 배 가운데)에서 앞뒤 자리가 z인 s */
function rowAt(skin, body, c, z) {
  let [lo, hi] = [0, body.total];
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (skin.at(mid, c)[2] < z) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * 하네스의 네 자리(가운데 선의 s).
 * @param barM 등에서 목 끈과 가슴 끈 사이의 길이(m), widthM 끈의 폭
 * @returns { nape 목 끈의 등 쪽, chest 목 끈의 가슴 쪽, back 가슴 끈의 등 쪽, belly 가슴 끈의 배 쪽 }
 */
export function landmarks(body, skin, { barM, widthM, front = 0.62 }) {
  const S = body.scale,
    nape = rowAt(skin, body, TOP, body.withers[2] + NECK_AHEAD * S),
    behind = Math.min(...body.legs.map((leg) => leg.z - leg.half - leg.loft * 0.4)) - BEHIND_LEG * S - widthM / 2,
    belly = rowAt(skin, body, 0, behind),
    under = rowAt(skin, body, 0, body.withers[2] + NECK_AHEAD * S);
  // 등 끈의 길이만큼 등을 따라 내려간다
  let [back, long, p] = [nape, 0, skin.at(nape, TOP)];
  while (long < barM && back > 0.002) {
    back -= 0.002;
    const q = skin.at(back, TOP);
    long += far(p, q);
    p = q;
  }
  back = clamp(back, rowAt(skin, body, TOP, behind - LEAN * S), rowAt(skin, body, TOP, behind + LEAN * S));
  // 목 앞쪽은 목이 앞으로 뻗어 있어서, 배에서 목까지의 길이로 자리를 정한다
  const neck = under + (body.total - under) * 0.55;
  return { nape, back: Math.min(back, nape - widthM * 1.6), belly, chest: mix(belly, Math.max(under, neck), front) };
}

/** 등 쪽 from과 배 쪽 to를 지나는 납작한 면이 몸과 만나는 선의 반쪽(+x 쪽). 등에서 배로 간다 */
function slice(body, skin, from, to, count) {
  const [a, b] = [skin.at(from, TOP), skin.at(to, 0)],
    face = unit(cross([1, 0, 0], minus(b, a)));
  return Array.from({ length: count + 1 }, (_, k) => {
    const c = TOP * (1 - k / count);
    let [lo, hi] = [0, body.total];
    const up = Math.sign(dot(minus(skin.at(hi, c), a), face)) || 1;
    for (let n = 0; n < 22; n++) {
      const mid = (lo + hi) / 2;
      if (dot(minus(skin.at(mid, c), a), face) * up < 0) lo = mid;
      else hi = mid;
    }
    return skin.at(k ? (k === count ? to : lo) : from, c);
  });
}

/** 양 끝을 잡고 몸 위에서 팽팽하게 당긴다. 목 끈은 가슴의 고리에 모여 V자가 된다 */
function pull(skin, line, much) {
  const now = line.map((p) => [...p]);
  for (let n = 0; n < Math.round(PULLS * much); n++)
    for (let k = 1; k < now.length - 1; k++) now[k] = skin.on(now[k].map((_, a) => (now[k - 1][a] + now[k + 1][a]) / 2));
  return now;
}

/** 목 끈이 가슴의 고리 가까이에서 처지지 않고 곧게 내려오게, 고리와 어깨 사이를 머리 쪽으로 조금 올린다 */
const raise = (body, skin, line, vee) =>
  line.map((p, k) => {
    const t = k / (line.length - 1),
      [s, c] = skin.seat(p);
    return skin.at(clamp(s + VEE * vee * body.scale * 6.75 * t * t * (1 - t), 0, body.total), c);
  });

/** 점들을 이은 선을 같은 길이로 다시 나눈다 */
function evenly(skin, line, count) {
  const long = [0];
  for (let k = 1; k < line.length; k++) long.push(long[k - 1] + far(line[k], line[k - 1]));
  let k = 1;
  return Array.from({ length: count + 1 }, (_, n) => {
    const goal = (n / count) * long.at(-1);
    while (k < line.length - 1 && long[k] < goal) k++;
    const t = clamp((goal - long[k - 1]) / (long[k] - long[k - 1] || 1), 0, 1);
    return skin.on(line[k - 1].map((v, a) => mix(v, line[k][a], t)));
  });
}

/** 몸을 한 바퀴 도는 끈. taut = 팽팽하게 당기는 정도(0이면 납작한 고리), vee = 앞이 V자로 모이는 정도(넓은 띠는 0) */
export function loopLine(body, skin, from, to, taut = 0, vee = 1) {
  const half = taut ? raise(body, skin, pull(skin, slice(body, skin, from, to, ROUGH), taut), vee) : slice(body, skin, from, to, HALF),
    right = evenly(skin, half, HALF),
    left = right.map(([x, y, z]) => [-x, y, z]);
  return makeLine(skin, [...left.toReversed(), ...right.slice(1)], true); // 배 → 왼쪽 → 등 → 오른쪽 → 배
}

/** 등 가운데 from에서 받침의 한 점 end(+x 쪽)까지 팽팽하게 당긴 끈과 그 거울. 앞은 받침이 이어받아 열려 있다 */
export function yokeLine(body, skin, from, end) {
  const start = skin.at(from, TOP),
    [s1, c1] = skin.seat(end),
    rough = Array.from({ length: ROUGH + 1 }, (_, k) => skin.at(mix(from, s1, k / ROUGH), mix(TOP, c1, k / ROUGH))),
    right = evenly(skin, pull(skin, [start, ...rough.slice(1, -1), skin.on(end)], 1), HALF);
  return makeLine(skin, [...right.map(([x, y, z]) => [-x, y, z]).toReversed(), ...right.slice(1)], false);
}

/** 몸의 한가운데를 따라 앞뒤로 가는 끈 */
export function middleLine(skin, c, from, to) {
  const n = Math.max(6, Math.round(Math.abs(to - from) / 0.004));
  return makeLine(skin, Array.from({ length: n + 1 }, (_, k) => skin.at(mix(from, to, k / n), c)), false);
}

/**
 * 끈이 지나는 길. 길의 자리 u는 가운데가 0이고, 고리는 등이 0이다.
 * @returns { long 길이(m), ground(u, v, up) 길을 따라 u, 옆으로 v, 겉에서 up인 점, frame(u) 그 자리의 방향들 }
 */
function makeLine(skin, points, closed) {
  const long = [0];
  for (let k = 1; k < points.length; k++) long.push(long[k - 1] + far(points[k], points[k - 1]));
  const total = long.at(-1),
    last = points.length - 1,
    middle = (u) => {
      let t = u + total / 2;
      if (closed) t = ((t % total) + total) % total;
      const goal = clamp(t, 0, total);
      let [lo, hi] = [0, last];
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (long[mid] <= goal) lo = mid;
        else hi = mid;
      }
      const b = (t - long[lo]) / (long[hi] - long[lo] || 1); // 열린 길은 끝을 지나서도 곧게 이어진다
      return points[lo].map((v, a) => mix(v, points[hi][a], b));
    },
    frame = (u) => {
      const p = middle(u),
        along = unit(minus(middle(u + REACH), middle(u - REACH))),
        higher = skin.on(p, 0.01),
        rough = minus(higher, skin.on(p)),
        out = unit(rough.map((v, a) => v - along[a] * dot(rough, along)));
      return { p, along, out, across: cross(along, out) };
    };
  // 끈을 그릴 때 같은 자리를 여러 번 물어서, 옆 방향은 미리 표로 만들어 둔다
  const N = Math.max(8, Math.round(total / 0.003)),
    sides = Array.from({ length: N + 1 }, (_, k) => frame(-total / 2 + (k / N) * total).across),
    side = (u) => {
      const t = clamp(((u + total / 2) / total) * N, 0, N - 1e-6),
        k = t | 0;
      return unit(sides[k].map((v, a) => mix(v, sides[k + 1][a], t - k)));
    };
  return {
    long: total,
    closed,
    frame,
    ground: (u, v, up = 0) => skin.on(middle(u).map((value, a) => value + side(u)[a] * v), up),
  };
}
