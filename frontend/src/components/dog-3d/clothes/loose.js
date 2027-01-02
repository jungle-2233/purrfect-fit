// 옷이 강아지보다 클 때: 사이즈표의 치수대로 재단한 천을 몸에 걸치고, 남는 만큼 배와 옆, 엉덩이로 늘어지게 한다.
import { blur, clamp, COLS, length3, mix, smooth } from "./grid.js";
import { keepOut, settle } from "./settle.js";
import { steady } from "./steady.js";

const TOP = COLS / 2;
const PRESSED = 0.25; // 딱 맞는 옷 밑에서 털이 눌리고 남는 높이. 서 있던 높이의 몇 배
const FOLDED = 0.1; // 남는 천 가운데 주름으로 접히는 몫
const LOW = 0.72; // 배에서 바닥까지의 높이 가운데 천이 처질 수 있는 몫. 넘는 천은 접힌 것으로 본다
const LEGGED = 0.45; // 바지가 이어진 옷은 가랑이에 걸려 이만큼만 처진다. 더 처지면 걸을 때 소매와 바지가 몸판을 뚫고 나온다
const CROWDED = 0.25; // LOW까지 처지고도 남는 둘레 가운데 천에 남겨 옆으로 부풀고 주름지게 하는 몫. 다 남기면 천이 바닥에 깔린다
const HEM = 0.06; // 접어 박은 밑단은 몸판보다 이만큼 좁다
const BAND = 0.16; // 시보리나 고무줄이 든 밑단은 더 오므라든다
// 줄마다의 둘레를 옷본에서 재면 배 쪽이 길어서 너무 길고, 몸을 가로질러 재면 비스듬히 처지는 몫이 빠진다. 둘을 이만큼 섞는다
const ROUND = 0.55;
const SMOOTHINGS = 3; // 밀어내고 펴기를 되풀이하는 횟수
const UNFOLDS = 32; // 겹쳐 접힌 곳을 펴는 횟수
const WIDE = 4; // 겹쳐 접힌 곳을 이만큼의 칸에 걸쳐 편다. 좁게 펴면 접힌 자국이 찢어진 틈처럼 남는다
const HANGING = [0.7, 0.2]; // 천의 겉과 몸에서 멀어지는 방향이 이만큼(cos) 벌어지면 겹쳐 접힌 것으로 본다
const FULL = 0.03; // 둘레가 이만큼(m) 남으면 다 늘어진 모습이다. 덜 남으면 몸에 얹힌 모습과 섞는다

/** 강아지 가슴 치수에 옷에 눌린 털과 천 두께를 더한 둘레(m). 앞다리와 허벅지는 옷 밖에 있으므로 넣지 않는다. */
export function trunkGirth(body, s, thick) {
  let fur = 0;
  for (let c = 0; c < COLS; c += 4) fur += (body.lay(s, c, PRESSED) + thick / 2) / (COLS / 4);
  return body.fit.measured.chestCm / 100 + 2 * Math.PI * fur;
}

/**
 * 줄마다 남는 천(m). 사이즈표의 둘레에서 몸통 둘레를 뺀다.
 * @param want 줄마다 옷의 둘레, full = 줄마다 털 위로 잰 몸 둘레(다리가 붙은 자리는 다리까지 들어 있다)
 */
export function spareCloth(want, full, trunk) {
  const spare = want.map((w, i) => Math.max(0, w - Math.min(full[i], trunk)));
  return blur(spare, want.length, 1, 3, 0);
}

/**
 * 헐렁한 옷이 놓인 자리.
 * @param base (줄, 칸) => 몸에 붙였을 때의 자리
 * @param share 칸마다 등 가운데 0 ~ 배 가운데 1. 옷감에서 잰 몫이다
 * @param lens 칸마다 몸에 놓일 수 있는 길이, cut = 칸마다 재단한 옷감의 길이(m)
 * @param arm 칸마다 목솔기에서 앞다리까지 몸을 따라 잰 길이, grow = 옷의 등 길이가 강아지의 몇 배인지
 * @param wants 줄마다 옷의 둘레, over = 가슴에서 남는 둘레(m)
 * @param item 상품 자료(item.json). 밑단에 시보리나 고무줄이 있는지와 부품의 자리를 읽는다
 * @param hole (줄, 칸)의 자리를 알려 주면 앞다리 구멍을 정하는 함수(armholes.js)
 * @returns pos: 점마다 자리, nor: 겉을 보는 방향, arms: 앞다리 구멍(armholes.js), laid: 처지기 전의 자리
 */
export function* hangLoose(
  body,
  { rows, base, share, lens, cut, arm, grow, wants, over, squash, thick, item, hole },
) {
  const banded = item.shape.hemBand > 0,
    droop = item.shape.legs ? LEGGED : LOW,
    laid = layOut(base, { rows, lens, cut, share, arm, grow }),
    pos = new Float32Array(rows * COLS * 3),
    line = Array.from({ length: TOP + 1 }, () => [0, 0, 0]),
    drops = new Float32Array(rows),
    goals = Float32Array.from({ length: rows }, (_, i) => {
      const t = i / (rows - 1),
        [back, belly] = [laid(i, TOP), laid(i, 0)],
        // 몸통을 가로지르는 줄은 앞뒤로 비스듬한 만큼만 둘레보다 길다
        across = Math.hypot(wants[i] / 2, back[2] - belly[2]),
        whole = halfCut(t, wants[i], { share, cut });
      return mix(whole, Math.min(whole, across), ROUND) * (1 - (banded ? BAND : HEM) * smooth(0.7, 1, t));
    });
  // 1. 줄마다 둘레의 아래쪽을 내려서 재단한 둘레만큼 길게 한다. 등은 그대로 얹혀 있다
  for (let i = 0; i < rows; i++) {
    const own = halfRow(laid, i, 0, line),
      goal = own + (goals[i] - own) * (1 - FOLDED);
    let [low, high] = [0, droop * laid(i, 0)[1]];
    if (halfRow(laid, i, high, line) > goal)
      for (let k = 0; k < 9; k++) {
        const middle = (low + high) / 2;
        if (halfRow(laid, i, middle, line) > goal) high = middle;
        else low = middle;
      }
    drops[i] = high;
    goals[i] = own + Math.min(goals[i] - own, mix(halfRow(laid, i, high, line) - own, goals[i] - own, CROWDED) / (1 - FOLDED));
  }
  const calm = blur(drops, rows, 1, 4, 0);
  for (let i = 0; i < rows; i++) {
    const all = halfRow(laid, i, calm[i], line),
      far = [0];
    for (let k = 1; k <= TOP; k++) far.push(far[k - 1] + dist(line[k], line[k - 1]));
    let k = 1;
    for (let q = 0; q <= TOP; q++) {
      const goal = share(TOP - q) * all;
      while (k < TOP && far[k] < goal) k++;
      const t = clamp((goal - far[k - 1]) / (far[k] - far[k - 1] || 1), 0, 1);
      const p = line[k].map((v, a) => mix(line[k - 1][a], v, t));
      pos.set(p, (i * COLS + TOP - q) * 3);
      pos.set([-p[0], p[1], p[2]], (i * COLS + ((TOP + q) % COLS)) * 3);
      if (q === TOP) pos[i * COLS * 3] = 0;
    }
  }
  // 2. 천의 무게로 내려앉힌다
  const on =
      (grid) =>
      (i, c, _, to = [0, 0, 0]) => {
        for (let k = 0; k < 3; k++) to[k] = grid[(i * COLS + c) * 3 + k];
        return to;
      },
    arms = hole(on(pos)), // 구멍은 옷감이 처지기 전에 한 번만 정한다
    // 천은 배가 처질 수 있는 데까지만 내려온다. 더 내려오면 앞다리 구멍이 발까지 끌려 내려가 다리가 천을 뚫은 것처럼 보인다
    low = (1 - droop) * Math.min(...Array.from({ length: rows }, (_, i) => base(i, 0)[1])),
    out = keepOut(body, thick * 0.6, low),
    moved = yield* settle({ from: pos, rows, cut, halves: goals, squash, hole: arms.hole, out }),
    much = smooth(0, FULL, over);
  if (much < 1)
    for (let e = COLS; e < rows * COLS; e++) {
      const p = base((e / COLS) | 0, e % COLS);
      for (let k = 0; k < 3; k++) moved[e * 3 + k] = mix(p[k], moved[e * 3 + k], much);
    }
  const push = () => {
    for (let e = COLS; e < rows * COLS; e++) out(moved, e * 3, squash[(e / COLS) | 0], arms.hole[e] < 0.004);
  };
  for (let k = 0; k < SMOOTHINGS; k++) {
    soften(moved, rows);
    push();
    yield;
  }
  yield* unfold(body, moved, rows);
  steady(moved, { rows, share, wants, lens: cut, hole: arms.hole }, item.parts);
  push();
  return { pos: moved, nor: normals(moved, rows), arms, laid };
}

/**
 * 재단한 길이 그대로 몸에 놓는다. 엉덩이나 뒷다리에 닿아 더 놓을 수 없는 천은 그 아래로 늘어뜨린다.
 * @returns (줄, 칸) => 자리
 */
function layOut(base, { rows, lens, cut, share, arm, grow }) {
  const spots = new Float32Array(rows * COLS * 3),
    end = rows - 1;
  for (let c = 0; c < COLS; c++) {
    const last = base(end, c),
      a = share(c),
      under = smooth(0.6, 0.95, a), // 배 쪽은 뒤로 비스듬히, 옆은 곧게 내려간다
      way = [0, -mix(1, 0.75, under), -0.66 * under],
      slack = arm[c] * (grow - 1) * smooth(0.35, 0.7, a), // 큰 옷은 목에서 앞다리까지의 천도 길어서 가슴 앞으로 처진다
      onBody = (v) => (v < arm[c] + slack ? (v * arm[c]) / (arm[c] + slack) : v - slack);
    for (let i = 0; i < rows; i++) {
      const long = onBody((cut[c] * i) / end),
        over = long - lens[c],
        u = clamp((long / lens[c]) * end, 0, end),
        k = Math.min(end - 1, u | 0),
        [p, q] = [base(k, c), base(k + 1, c)];
      for (let n = 0; n < 3; n++)
        spots[(i * COLS + c) * 3 + n] = over > 0 ? last[n] + way[n] * over : mix(p[n], q[n], u - k);
    }
  }
  return (i, c) => {
    const o = (i * COLS + c) * 3;
    return [spots[o], spots[o + 1], spots[o + 2]];
  };
}

/** 재단한 천에서 한 줄의 반쪽(등 가운데 → 배 가운데) 길이. 등판이 배판보다 길면 밑단 쪽 줄은 비스듬해서 더 길다 */
export function halfCut(t, want, { share, cut }) {
  let sum = 0;
  for (let c = TOP; c > 0; c--)
    sum += Math.hypot(((share(c - 1) - share(c)) * want) / 2, (cut[c - 1] - cut[c]) * t);
  return sum;
}

/** 점의 자리를 이웃과 고르게 한다. 목솔기는 그대로 둔다 */
function soften(pos, rows) {
  for (let k = 0; k < 3; k++) {
    const soft = blur(axisOf(pos, k), rows, COLS, 1.3, 1.3);
    for (let e = COLS; e < rows * COLS; e++)
      pos[e * 3 + k] = mix(pos[e * 3 + k], soft[e], smooth(0, 6, e / COLS));
  }
}

/** 겹쳐 접혀 겉이 몸 쪽을 보는 곳만 둥글게 편다. 그대로 두면 천이 접힌 자리에서 서로 뚫고 나와 찢어진 것처럼 보인다 */
function* unfold(body, pos, rows) {
  const N = rows * COLS,
    away = new Float32Array(N * 3); // 점마다 몸에서 멀어지는 방향
  for (let e = COLS; e < N; e++) {
    const p = pos.subarray(e * 3, e * 3 + 3),
      [s, c, r] = body.polar(...p),
      q = body.place(s, c, r + 0.01);
    for (let k = 0; k < 3; k++) away[e * 3 + k] = (q[k] - p[k]) * 100;
  }
  for (let pass = 0; pass < UNFOLDS; pass++) {
    const nor = normals(pos, rows),
      over = new Float32Array(N);
    for (let e = COLS, o = e * 3; e < N; e++, o += 3)
      over[e] = smooth(...HANGING, nor[o] * away[o] + nor[o + 1] * away[o + 1] + nor[o + 2] * away[o + 2]);
    if (over.every((v) => v < 0.01)) return;
    const share = blur(over, rows, COLS, WIDE, WIDE),
      soft = [0, 1, 2].map((k) => blur(axisOf(pos, k), rows, COLS, WIDE, WIDE));
    for (let e = COLS; e < N - COLS; e++) {
      const much = Math.min(1, share[e] * 2) * smooth(0, 6, e / COLS);
      if (much < 0.01) continue;
      for (let k = 0; k < 3; k++) pos[e * 3 + k] = mix(pos[e * 3 + k], soft[k][e], much);
    }
    if (pass % 8 === 7) yield;
  }
}

/** 점마다의 자리에서 한 축(k)의 값만 모은다 */
function axisOf(pos, k) {
  const list = new Float32Array(pos.length / 3);
  for (let e = 0; e < list.length; e++) list[e] = pos[e * 3 + k];
  return list;
}
const dist = (a, b) => length3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 한 줄의 반쪽(등 가운데 → 배 가운데)을 drop만큼 처지게 해서 line에 담고 길이를 돌려준다. */
function halfRow(base, i, drop, line) {
  let sum = 0;
  for (let q = 0; q <= TOP; q++) {
    const c = TOP - q,
      p = base(i, c),
      down = Math.cos((c / COLS) * 2 * Math.PI), // 1 = 배, -1 = 등
      side = Math.sin((c / COLS) * 2 * Math.PI);
    line[q][0] = p[0] + drop * 0.1 * side * smooth(-0.6, 0.2, down);
    line[q][1] = p[1] - drop * smooth(-0.45, 0.55, down);
    line[q][2] = p[2];
    if (q) sum += dist(line[q], line[q - 1]);
  }
  return sum;
}

function normals(pos, rows) {
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < rows; i++) {
    const up = Math.max(i - 1, 0) * COLS,
      down = Math.min(i + 1, rows - 1) * COLS;
    for (let c = 0; c < COLS; c++) {
      const o = (i * COLS + c) * 3,
        right = (i * COLS + ((c + 1) % COLS)) * 3,
        left = (i * COLS + ((c + COLS - 1) % COLS)) * 3,
        below = (down + c) * 3,
        above = (up + c) * 3,
        ax = pos[right] - pos[left],
        ay = pos[right + 1] - pos[left + 1],
        az = pos[right + 2] - pos[left + 2],
        bx = pos[below] - pos[above],
        by = pos[below + 1] - pos[above + 1],
        bz = pos[below + 2] - pos[above + 2],
        x = by * az - bz * ay,
        y = bz * ax - bx * az,
        z = bx * ay - by * ax,
        l = length3(x, y, z) || 1;
      nor[o] = x / l;
      nor[o + 1] = y / l;
      nor[o + 2] = z / l;
    }
  }
  return nor;
}
