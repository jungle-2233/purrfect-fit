// 머리에서 내려온 털(수염, 귀털)이 옷 위에서 끝나는 모양.
// 맨몸에서는 털끝이 가슴털에 섞여 안 보이지만, 옷 위에서는 성긴 털끝이 옷을 뚫고 나온 털처럼 보인다. 그래서 빽빽한 데까지만 남기고 끝을 가닥으로 모은다.
import { clamp, COLS, mix, smooth } from "./grid.js";

const HALF = 45; // 가슴 가운데에서 양옆으로 이 칸까지 본다. 목덜미 쪽은 털이 옷을 따라 뒤로 누우므로 높이로 자르지 않는다
const CELL = 0.002; // 빽빽함을 재는 높이 칸(m)
const ROWS = 200;
const SOME = 40000; // 이만큼의 털로만 잰다
const THIN = [0.6, 0.3]; // 가장 빽빽한 곳의 이만큼보다 성기면 털끝으로 보지 않는다. 짧은 수염, 긴 수염. 귀털은 수염보다 훨씬 빽빽하므로 수염과 견준다
const FRONT = 15; // 가슴 가운데에서 이 칸까지가 수염이다
const PART = { wide: 8, near: 14, thin: 0.25, tall: 0.024 }; // 턱 밑에서 좌우로 갈라진 틈: 틈의 가장 넓은 폭(칸), 털을 당겨 올 폭(칸), 이만큼보다 성기면 틈, 털끝에서 이 높이(m)까지 본다
const LOCK = 3.6; // 가닥 하나의 폭(칸)
const TAPER = 0.011; // 가닥의 가장자리 털은 가운데보다 이만큼(m) 짧다
const UNEVEN = 0.007; // 가닥마다 길이가 다른 정도(m)
const GATHER = 0.55; // 털끝이 가닥 가운데로 모이는 정도
const LONG = [0.018, 0.035]; // 수염이 이보다 짧으면(m) 가닥지지 않고 고르게 끝난다. 이보다 길면 뚜렷하게 가닥진다
const EVEN = 0.15; // 짧은 수염이 가닥지는 정도
const fringes = new WeakMap(); // 몸마다 한 번만 잰다

/** 가슴 가운데를 0으로 한 둘레의 자리(칸). 오른쪽이 +, 왼쪽이 - */
const across = (c) => (c > COLS / 2 ? c - COLS : c);
/** 번호마다 정해진 값(0~1) */
const pick = (n) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

const middleOf = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** 머리털이 둘레의 자리와 높이마다 몇 올 지나가는지(many) 세고, 앞에서 아래로 늘어진 털의 길이(long, m)를 잰다 */
function count(body) {
  const { meta, reach, fur } = body.dog,
    { K, lo, size } = meta,
    high = CELL * body.scale,
    head = meta.bones.map(({ name }) => /^(head|jaw|ear)/.test(name)),
    many = new Float32Array(HALF * 2 * ROWS),
    lengths = [];
  for (let i = 0; i < Math.min(fur.root.length / 4, SOME); i++) {
    const o = i * 4,
      w = [fur.wgt[o], fur.wgt[o + 1], 255 - fur.wgt[o] - fur.wgt[o + 1]];
    if (w.reduce((sum, v, k) => sum + (head[fur.bone[o + k]] ? v : 0), 0) < 128) continue;
    const p = body.at([0, 1, 2].map((k) => (fur.root[o + k] / 65535) * size[k] + lo[k])),
      len = (fur.root[o + 3] / 65535) * reach * body.scale;
    let a = p,
      from = across(body.polar(...p)[1]),
      last = -1;
    const root = from;
    for (let k = 1; k < K; k++) {
      const v = fur.pts[i * K + k],
        b = [v & 511, (v >> 9) & 511, (v >> 18) & 511].map((x, j) => p[j] + (x / 255 - 1) * len),
        to = across(body.polar(...b)[1]),
        steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / high);
      // 목덜미를 넘어가는 마디는 세지 않는다. 앞을 거치지 않는데 자리의 번호만 끝에서 끝으로 바뀐다
      for (let n = Math.abs(to - from) < HALF ? 1 : steps + 1; n <= steps; n++) {
        const u = mix(from, to, n / steps),
          y = mix(a[1], b[1], n / steps);
        if (Math.abs(u) >= HALF || y < 0 || y >= ROWS * high) continue;
        const at = Math.floor(u + HALF) * ROWS + Math.floor(y / high);
        if (at !== last) many[at]++;
        last = at;
      }
      [a, from] = [b, to];
    }
    if (p[1] - a[1] > len / 2 && Math.abs(root) < FRONT * 2) lengths.push(len);
  }
  return { many, long: lengths.length ? middleOf(lengths) / body.scale : 0 };
}
const blur = (list, r) =>
  list.map((_, i) => {
    const near = list.slice(Math.max(0, i - r), i + r + 1);
    return near.reduce((a, b) => a + b, 0) / near.length;
  });

/** @returns { line: 자리마다 털끝의 높이(m), part: [왼쪽, 오른쪽] 갈라진 틈의 끝(칸). 틈이 없으면 null, clump: 가닥지는 정도(0~1) } */
function measure(body) {
  const { many, long } = count(body),
    clump = mix(EVEN, 1, smooth(...LONG, long)),
    high = CELL * body.scale,
    columns = Array.from({ length: HALF * 2 }, (_, u) => many.subarray(u * ROWS, (u + 1) * ROWS)),
    dense = columns.map((_, u) => {
      const near = columns.slice(Math.max(0, u - 1), u + 2);
      return Array.from({ length: ROWS }, (_, y) => near.reduce((sum, c) => sum + c[y], 0) / near.length);
    }),
    most = dense.map((column) => Math.max(...column)),
    front = middleOf(most.slice(HALF - FRONT, HALF + FRONT)),
    end = dense.map((column, u) => {
      const least = Math.max(1, Math.min(most[u], front) * mix(...THIN, clump)),
        y = column.findIndex((v, i) => v >= least && column[i + 1] >= least);
      return y < 0 ? ROWS * high : y * high;
    });
  // 턱 밑에서 털이 좌우로 갈라진 곳은 옆의 털끝을 따른다
  const beside = [
      ...end.slice(HALF - PART.near, HALF - PART.wide),
      ...end.slice(HALF + PART.wide, HALF + PART.near),
    ],
    floor = middleOf(beside),
    from = Math.round(floor / high),
    under = columns
      .slice(HALF - PART.near, HALF + PART.near)
      .map((c) => c.slice(from, from + Math.round(PART.tall / CELL)).reduce((a, b) => a + b, 0)),
    usual = middleOf(under) * PART.thin;
  let part = null;
  for (let u = -PART.wide; u < PART.wide; u++) {
    if (under[u + PART.near] >= usual) continue;
    part ??= [u, u];
    part[1] = u + 1;
  }
  if (part) for (let u = part[0] - 1; u <= part[1]; u++) end[u + HALF] = Math.min(end[u + HALF], floor);
  return { line: blur(end, 2), part, clump };
}

/**
 * @returns {{ tidy, end }}
 * tidy(P, K, len) = 털 한 올(P = 점 K개의 자리)의 끝을 가닥으로 모으고 갈라진 틈을 메운다. 모양을 바꿨으면 true
 * end(c, i) = i번째 털이 둘레의 자리 c에서 끝나는 높이
 */
export function fringeOf(body) {
  if (fringes.has(body)) return fringes.get(body);
  const { line, part, clump } = measure(body),
    S = body.scale,
    /** 가닥의 가운데와 번호 */
    lock = (u) => {
      const n = Math.round(u / LOCK),
        middle = (k) => (k + (pick(k + 7) - 0.5) * 0.7) * LOCK;
      return [n - 1, n, n + 1]
        .map((k) => [middle(k), k])
        .sort((a, b) => Math.abs(a[0] - u) - Math.abs(b[0] - u))[0];
    };
  /** 갈라진 틈의 양옆에 있는 자리를 틈 쪽으로 펴서 메운다 */
  function close(u) {
    if (!part) return u;
    const middle = (part[0] + part[1]) / 2,
      side = u < middle ? -1 : 1,
      gap = (part[1] - part[0]) / 2,
      far = Math.abs(u - middle) - gap;
    return far >= PART.near ? u : middle + (side * Math.max(0, far) * (gap + PART.near)) / PART.near;
  }
  const fringe = {
    line,
    part,
    clump,
    end(c, i) {
      const u = across(c);
      if (Math.abs(u) >= HALF - 1) return -Infinity;
      const [middle, n] = lock(u),
        side = clamp(Math.abs(u - middle) / (LOCK * 0.6), 0, 1),
        at = u + HALF - 0.5,
        low = mix(
          line[Math.max(0, Math.floor(at))],
          line[Math.min(HALF * 2 - 1, Math.ceil(at))],
          at - Math.floor(at),
        );
      return low + ((TAPER * side ** 1.5 + UNEVEN * pick(n + 31)) * clump + 0.004 * pick(i)) * S;
    },
    tidy(P, K) {
      const e = (K - 1) * 3,
        tip = across(body.polar(P[e], P[e + 1], P[e + 2])[1]);
      if (Math.abs(tip) >= HALF - 1) return false;
      const pull = (lock(close(tip))[0] - close(tip)) * GATHER * clump;
      for (let k = 1; k < K; k++) {
        const o = k * 3,
          t = k / (K - 1),
          [s, c, r] = body.polar(P[o], P[o + 1], P[o + 2]),
          u = across(c),
          to = mix(u, close(u), smooth(0, 0.3, t)) + pull * smooth(0, 1, t),
          a = body.place(s, c, r),
          b = body.place(s, to < 0 ? to + COLS : to, r);
        for (let j = 0; j < 3; j++) P[o + j] += b[j] - a[j];
      }
      return true;
    },
  };
  fringes.set(body, fringe);
  return fringe;
}
