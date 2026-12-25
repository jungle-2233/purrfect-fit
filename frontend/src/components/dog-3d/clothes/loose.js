// 옷이 강아지보다 클 때: 남는 천이 얼마인지 재고, 등과 어깨에 얹힌 채 배와 옆으로 처지게 한다.
import { armholes } from "./armholes.js";
import { blur, clamp, COLS, mix, smooth } from "./grid.js";
import { keepOut, settle } from "./settle.js";

const TOP = COLS / 2;
const PRESSED = 0.25; // 딱 맞는 옷 밑에서 털이 눌리고 남는 높이. 서 있던 높이의 몇 배
const FOLDED = 0.12; // 남는 천 가운데 주름으로 접히는 몫
const LOW = 0.6; // 배에서 바닥까지의 높이 가운데 천이 처질 수 있는 몫. 넘는 천은 접힌 것으로 본다
const SMOOTHINGS = 6; // 밀어내고 펴기를 되풀이하는 횟수. 적으면 치와와처럼 마른 강아지의 무릎이 밑단을 뚫는다
const LONGER = 1.22; // 놓일 자리보다 이만큼까지 긴 등 길이는 밑단이 엉덩이로 내려오고 주름지는 데 쓴다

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

/** 줄마다 배가 처지는 거리(m). 둘레가 남은 만큼 앞뒤 두 겹으로 나뉘어 내려오므로 남는 천의 절반이다. */
export const dropOf = (spare) => spare / 2;

/**
 * 헐렁한 옷이 놓인 자리.
 * @param base (줄, 칸) => 몸에 붙였을 때의 자리
 * @param share 칸마다 등 가운데 0 ~ 배 가운데 1. 옷감에서 잰 몫이다
 * @param lens 칸마다 놓인 길이, cut = 칸마다 옷감의 길이(m)
 * @param grow 옷이 몸통보다 몇 배 큰지. 앞다리 구멍도 이만큼 크다
 * @returns pos: 점마다 자리, nor: 겉을 보는 방향, arms: 앞다리 구멍(armholes.js)
 */
export function hangLoose(body, { rows, base, share, spare, squash, lens, cut, thick, grow }) {
  const pos = new Float32Array(rows * COLS * 3),
    line = Array.from({ length: TOP + 1 }, () => [0, 0, 0]);
  const drops = new Float32Array(rows);
  // 1. 줄마다 둘레의 아래쪽을 내려서 옷의 둘레만큼 길게 한다. 등은 그대로 얹혀 있다
  for (let i = 0; i < rows; i++) {
    let [low, high] = [0, LOW * base(i, 0)[1]];
    const goal = halfRow(base, i, 0, line) + (spare[i] * (1 - FOLDED)) / 2;
    if (halfRow(base, i, high, line) > goal)
      for (let k = 0; k < 9; k++) {
        const middle = (low + high) / 2;
        if (halfRow(base, i, middle, line) > goal) high = middle;
        else low = middle;
      }
    drops[i] = high;
  }
  const calm = blur(drops, rows, 1, 3, 0);
  for (let i = 0; i < rows; i++) {
    const all = halfRow(base, i, calm[i], line),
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
    first = armholes(body, rows, on(pos), grow),
    out = keepOut(body, thick * 0.6),
    long = Float32Array.from(lens, (l, c) => clamp(cut[c], l, l * LONGER)),
    moved = settle({ from: pos, rows, lens: long, squash, hole: first.hole, out });
  const push = () => {
    for (let e = COLS; e < rows * COLS; e++) out(moved, e * 3, squash[(e / COLS) | 0], first.hole[e] < 0.004);
  };
  soften(moved, rows);
  settleBy(moved, base, spare, rows);
  // 덜 처지게 옮긴 천이 허벅지 모서리를 가로지르지 않게, 밀어내고 펴기를 되풀이한다
  for (let k = 0; k < SMOOTHINGS; k++) {
    push();
    soften(moved, rows);
  }
  push();
  return { pos: moved, nor: normals(moved, rows), arms: armholes(body, rows, on(moved), grow) };
}

/** 점의 자리를 이웃과 고르게 한다. 목솔기는 그대로 둔다 */
function soften(pos, rows) {
  for (let k = 0; k < 3; k++) {
    const soft = blur(
      Float32Array.from({ length: rows * COLS }, (_, e) => pos[e * 3 + k]),
      rows,
      COLS,
      1.6,
      1.6,
    );
    for (let e = COLS; e < rows * COLS; e++) pos[e * 3 + k] = mix(pos[e * 3 + k], soft[e], smooth(0, 6, e / COLS));
  }
}

/** 배가 남는 천의 절반만큼만 처지게 움직임을 줄인다. 남는 천이 없으면 몸에 얹힌 자리와 같아져서, 붙은 옷과 끊기지 않는다. */
function settleBy(moved, base, spare, rows) {
  const keep = Float32Array.from({ length: rows }, (_, i) => {
    const goal = dropOf(spare[i]),
      fell = base(i, 0)[1] - moved[i * COLS * 3 + 1];
    return (goal / Math.max(goal, fell, 1e-6)) * smooth(0, 0.02, spare[i]);
  });
  const calm = blur(keep, rows, 1, 2, 0);
  for (let e = 0; e < rows * COLS; e++) {
    const from = base((e / COLS) | 0, e % COLS);
    for (let k = 0; k < 3; k++) moved[e * 3 + k] = mix(from[k], moved[e * 3 + k], calm[(e / COLS) | 0]);
  }
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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
  const nor = new Float32Array(pos.length),
    at = (i, c, k) => pos[(clamp(i, 0, rows - 1) * COLS + ((c + COLS) % COLS)) * 3 + k];
  for (let i = 0; i < rows; i++)
    for (let c = 0; c < COLS; c++) {
      const a = [0, 1, 2].map((k) => at(i, c + 1, k) - at(i, c - 1, k)),
        b = [0, 1, 2].map((k) => at(i + 1, c, k) - at(i - 1, c, k)),
        n = [b[1] * a[2] - b[2] * a[1], b[2] * a[0] - b[0] * a[2], b[0] * a[1] - b[1] * a[0]],
        l = Math.hypot(...n) || 1;
      nor.set(
        n.map((v) => v / l),
        (i * COLS + c) * 3,
      );
    }
  return nor;
}
