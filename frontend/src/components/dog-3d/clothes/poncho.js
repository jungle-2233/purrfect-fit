// 판초의 틀. 옷본을 자르고(poncho-cut.js) 몸 위에 늘어뜨린 뒤(poncho-drape.js) 접힌 목과 술을 단다.
import { girthAt, neckSeam, NECK_SQUASH } from "./body.js";
import { makeFringe } from "./fringe.js";
import { clamp, COLS, mix } from "./grid.js";
import { AROUND, BACK, cutPoncho, dist, lerp, ROWS } from "./poncho-cut.js";
import { drape, pushOut, SQUASH } from "./poncho-drape.js";

const TOP = COLS / 2; // 등 가운데 칸

const colAt = (angle) => TOP - (angle / (2 * Math.PI)) * COLS; // 0 = 목 뒤, π = 목 앞

/** 원래 있던 점을 지나면서 가로는 돌아 이어지고 세로는 끝에서 멈추게 두 배로 촘촘히 한다. */
function finer(X) {
  const wrap = (j) => (j + AROUND) % AROUND,
    half = (a, b, c, d) => a.map((_, k) => (-a[k] + 9 * b[k] + 9 * c[k] - d[k]) / 16),
    wide = X.map((row) =>
      Array.from({ length: AROUND * 2 }, (_, j) =>
        j % 2
          ? half(row[wrap((j >> 1) - 1)], row[j >> 1], row[wrap((j >> 1) + 1)], row[wrap((j >> 1) + 2)])
          : row[j >> 1],
      ),
    ),
    last = ROWS - 1;
  return Array.from({ length: last * 2 + 1 }, (_, i) => {
    const k = i >> 1;
    return i % 2
      ? wide[k].map((_, j) =>
          half(wide[Math.max(0, k - 1)][j], wide[k][j], wide[k + 1][j], wide[Math.min(last, k + 2)][j]),
        )
      : wide[k];
  });
}

/** 판초를 만든다. 오래 걸려서 중간중간 쉰다(turns.js) */
export function* makePoncho(body, item, size) {
  const { shape, material } = item,
    back = size.backCm / 100,
    neckLen = size.neckCm / 100,
    thick = (material.thicknessMm ?? 3) / 1000,
    roll = clamp((size.collarCm ?? 0) / 200, 0.012, 0.055); // 접힌 목의 높이
  // 1. 목솔기 자리: 옷의 목둘레가 털 위로 들어맞는 곳
  const neck = neckSeam(body, neckLen, 1.1, roll);
  const slack = Math.max(0, neckLen - girthAt(body, neck, NECK_SQUASH)) / (2 * Math.PI),
    ringR = (angle, s = neck) =>
      body.read(body.R, s, colAt(angle)) +
      body.lay(s, colAt(angle), NECK_SQUASH) +
      slack * (0.35 + (1.3 * (1 - Math.cos(angle))) / 2),
    ringAt = (angle) => body.place(neck, colAt(angle), ringR(angle));
  // 목둘레를 앞판과 뒤판이 옷본의 길이대로 반씩 나눠 갖게 한다
  const FINE = 360,
    along = [0];
  for (let i = 1; i <= FINE; i++)
    along.push(
      along[i - 1] +
        dist(ringAt((i / FINE - 0.5) * 2 * Math.PI), ringAt(((i - 1) / FINE - 0.5) * 2 * Math.PI)),
    );
  const full = along[FINE],
    mid = along[FINE / 2];
  const angleOf = (len) => {
    let u = len + mid,
      turn = 0;
    while (u > full) {
      u -= full;
      turn++;
    }
    while (u < 0) {
      u += full;
      turn--;
    }
    let i = 1;
    while (i < FINE && along[i] < u) i++;
    return ((i - 1 + (u - along[i - 1]) / (along[i] - along[i - 1])) / FINE - 0.5 + turn) * 2 * Math.PI;
  };
  const angles = Array.from({ length: AROUND }, (_, j) =>
      angleOf(
        j < BACK
          ? mix(-full / 4, full / 4, j / BACK)
          : mix(full / 4, full * 0.75, (j - BACK) / (AROUND - BACK)),
      ),
    ),
    IN = angles.map(ringAt),
    tilt = body.place(neck + 0.01, 0, 0).map((v, i) => (v - body.place(neck, 0, 0)[i]) / 0.01),
    center = body.place(neck, 0, 0);
  // 2. 옷본. 비스듬한 목 때문에 남는 등 길이(spare)는 옷깃 밑으로 넣는다
  const spare = Math.max(0, (IN[0][2] + IN[BACK][2]) / 2 - IN[BACK / 2][2]) * 1.15;
  const pattern = cutPoncho(shape, size, spare),
    lift = thick * 0.4,
    collide = pushOut(body);
  // 3. 몸 위에 늘어뜨리기
  const X = yield* drape(body, pattern, { points: IN, angles, center, tilt }, lift, collide);
  // 4. 그릴 조각: 천
  const at = (i, j) => {
      const o = (i * AROUND + j) * 3;
      return [X[o], X[o + 1], X[o + 2]];
    },
    F = finer(Array.from({ length: ROWS }, (_, i) => Array.from({ length: AROUND }, (_, j) => at(i, j)))),
    rows = F.length,
    parts = [],
    where = (p) => {
      const [s, c] = body.polar(...p);
      return [s, c];
    };
  for (const row of F) {
    const q = row.map((p, j) =>
      p.map(
        (v, k) => v * 0.5 + (row[(j + 1) % row.length][k] + row[(j - 1 + row.length) % row.length][k]) * 0.25,
      ),
    );
    q.forEach((p, j) => {
      row[j] = p;
    });
  }
  // 무늬는 사진 속 옷의 cm 그대로 붙인다. 큰 사이즈는 사진 바깥에 이어 붙인 옷감까지 보인다
  const { fabric } = shape,
    uv = (p) => [
      0.5 + ((p[0] * 200) / fabric.widthCm) * shape.photoHalf,
      1 - clamp(mix(shape.photoTop, shape.photoBottom, (p[1] * 100) / fabric.backCm), shape.photoTop, 0.998),
    ],
    between = (T, i, j) => {
      const a = T[i >> 1][j >> 1],
        b = T[(i + 1) >> 1][(j + 1) >> 1];
      return lerp(a, b, 0.5);
    };
  const sheet = (from, to, T) => {
    const part = {
      pos: [],
      uv: [],
      edge: [],
      s: [],
      c: [],
      free: [],
      cols: to - from + 1,
      rows,
      flip: true,
      open: true,
      net: true,
    };
    for (let i = 0; i < rows; i++)
      for (let j = from; j <= to; j++) {
        const p = F[i][j % (AROUND * 2)],
          w = where(p),
          hang = Math.max(
            0,
            body.polar(...p)[2] - body.read(body.R, w[0], w[1]) - body.lay(w[0], w[1], SQUASH) - lift - 0.012,
          );
        part.pos.push(...p);
        part.uv.push(...uv(between(T, i, j - from)));
        part.edge.push(1, 9);
        part.s.push(w[0]);
        part.c.push(w[1]);
        part.free.push(clamp(hang / 0.05, 0, 0.5));
      }
    parts.push(part);
  };
  sheet(0, BACK * 2, pattern.back);
  sheet(BACK * 2, AROUND * 2, pattern.front);
  // 접힌 골지 목: 목솔기에서 위로 올라갔다가 바깥으로 한 번 접힌다
  const line = [
      [-0.1, 0.001],
      [-0.12, 0.0045],
      [-0.06, 0.0068],
      ...Array.from({ length: 9 }, (_, k) => [mix(0.05, 0.95, k / 8), 0.0072]),
      [1.03, 0.006],
      [1.05, 0.0025],
      [1, -0.0015],
    ],
    ribs = 72,
    collar = { pos: [], uv: [], edge: [], s: [], c: [], cols: ribs * 2 + 1, rows: line.length };
  for (const [h, o] of line)
    for (let j = 0; j <= ribs * 2; j++) {
      const g = (j / ribs - 1) * Math.PI,
        s = neck + h * roll,
        r =
          Math.min(
            body.read(body.R, Math.min(s, body.total), colAt(g)),
            body.read(body.R, neck, colAt(g)) * 1.03,
          ) +
          body.lay(Math.min(s, body.total), colAt(g), NECK_SQUASH) +
          slack * (0.35 + (1.3 * (1 - Math.cos(g))) / 2) * (1 - 0.35 * Math.max(h, 0)) +
          o;
      collar.pos.push(...body.place(s, colAt(g), r));
      const u = Math.abs((((j / (ribs * 2)) * 4) % 2) - 1);
      collar.uv.push(
        0.5 + (u * 2 - 1) * shape.collarHalf,
        1 - mix(shape.collarBottom, shape.collarTop, clamp(h, 0, 1) * 0.55),
      );
      collar.edge.push(1, 9);
      collar.s.push(Math.min(s, body.total));
      collar.c.push(((colAt(g) % COLS) + COLS) % COLS);
    }
  parts.push(collar);
  if (shape.fringeCm) parts.push(makeFringe(body, item, F, back, collide, 0.0035));
  // 열린 가장자리: 밑단과 접힌 목의 위쪽 끝
  const top = collar.pos.slice((line.length - 1) * collar.cols * 3);
  return { parts, rims: [...F.at(-1).flat(), ...top] };
}
