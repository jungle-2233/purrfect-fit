// 몸통을 감싸는 옷(조끼, 민소매, 티셔츠)의 틀. 사이즈표의 cm대로 목·가슴·등을 만들고 몸 위에 얹는다.
import { armholes } from "./armholes.js";
import { neckSeam } from "./body.js";
import { blur, clamp, COLS, mix, smooth } from "./grid.js";
import { makeSleeve } from "./sleeve.js";
import { coverTube } from "./tube-cover.js";

const ROWS = 104; // 목솔기에서 밑단까지
const TOP = COLS / 2; // 등 가운데 칸
const HALF = COLS / 2;
const cm = 0.01;

const lerpList = (list, t) => {
  const u = clamp(t, 0, 1) * (list.length - 1),
    i = Math.min(list.length - 2, u | 0);
  return mix(list[i], list[i + 1], u - i);
};

/**
 * @param body makeBody의 결과
 * @param item 상품 자료(item.json)
 * @param size 사이즈표 한 줄. 옷의 실제 치수(cm)
 * @returns parts: 그릴 조각들(pack.js), cover: 털과 살을 숨길 때 쓰는 덮인 자리(tube-cover.js)
 */
export function makeTube(body, item, size) {
  const { shape, material } = item,
    S = body.scale,
    thick = (material.thicknessMm ?? 2) / 1000,
    press = body.press,
    neckLen = size.neckCm * cm,
    chestLen = size.chestCm * cm,
    backLen = size.backCm * cm,
    collar = shape.collar
      ? size.collarCm
        ? size.collarCm * cm
        : (backLen * shape.collar) / (1 - shape.collar)
      : 0; // 표에 목 높이가 없으면 사진 비율로
  // 1. 목솔기 자리: 목 뒤 아래쪽에서 시작해 옷의 목둘레가 들어맞는 곳까지 올라간다
  const neck = neckSeam(body, neckLen, 1.05);
  // 2. 둘레 방향 눈금 a: 등 가운데 0, 배 가운데 1. 가슴 자리에서 잰 길이로 정한다
  const legZ = (body.legs[0].z + body.legs[1].z) / 2;
  let chestS = 0;
  while (body.place(chestS, 0, 0)[2] < legZ - 0.04 * S) chestS += 0.002;
  const ring = Array.from({ length: HALF + 1 }, (_, k) =>
      body.place(chestS, TOP - k, body.read(body.R, chestS, TOP - k) + press),
    ),
    arc = [0];
  for (let k = 1; k <= HALF; k++)
    arc.push(arc[k - 1] + Math.hypot(...ring[k].map((v, i) => v - ring[k - 1][i])));
  const share = (c) => arc[Math.min(Math.abs(c - TOP), HALF)] / arc[HALF];
  // 3. 칸마다 목솔기에서 밑단까지의 길이. 등은 사이즈표, 옆은 사진의 밑단 모양, 배는 배판 길이(없으면 등의 비율)
  const legBack = legZ - body.legs[0].half - 0.026 * S,
    need = lengthTo(body, neck, 0, press + thick, legBack),
    bellyLen = Math.min(
      Math.max(size.bellyCm ? size.bellyCm * cm : backLen * (shape.bellyRatio ?? 0.64), need),
      Math.max(backLen, need),
    );
  const lengthAt = (a) => {
    const side = backLen * lerpList(shape.hem, 1);
    return a < 0.5 ? backLen * lerpList(shape.hem, a * 2) : mix(side, bellyLen, smooth(0.5, 0.93, a));
  };
  // 4. 몸 위에 길이대로 줄을 긋는다
  const N = ROWS * COLS,
    sAt = new Float32Array(N),
    rBody = new Float32Array(N),
    down = new Float32Array(N),
    lens = new Float32Array(COLS);
  for (let c = 0; c < COLS; c++) {
    const L = (lens[c] = lengthAt(share(c))),
      off = press + thick;
    let s = neck,
      d = 0,
      p = body.place(s, c, body.read(body.R, s, c) + off).slice(),
      i = 0;
    sAt[c] = s;
    while (i < ROWS - 1) {
      const s2 = Math.max(-0.05, s - 0.0015),
        q = body.place(s2, c, body.read(body.R, s2, c) + off).slice(),
        l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      while (i < ROWS - 1 && d + l >= (L * (i + 1)) / (ROWS - 1)) {
        i++;
        sAt[i * COLS + c] = mix(s, s2, ((L * i) / (ROWS - 1) - d) / l);
      }
      d += l;
      s = s2;
      p = q;
      if (s <= -0.049) {
        while (++i < ROWS) sAt[i * COLS + c] = s;
        break;
      }
    }
  }
  const sSoft = blur(sAt, ROWS, COLS, 0, 2);
  for (let e = 0; e < N; e++) {
    sAt[e] = e < COLS ? neck : sSoft[e];
    rBody[e] = body.read(body.R, sAt[e], e % COLS);
    down[e] = (lens[e % COLS] * ((e / COLS) | 0)) / (ROWS - 1);
  }
  // 5. 줄마다 옷 둘레와 몸 둘레를 견줘서, 남는 천은 배 쪽으로 처지게 하고 모자라면 털을 더 누른다
  const at = (i, c, off, to = [0, 0, 0]) => body.place(sAt[i * COLS + c], c, rBody[i * COLS + c] + off, to),
    ease = new Float32Array(ROWS),
    tight = new Float32Array(ROWS),
    wide = Math.max(...shape.width);
  for (let i = 0; i < ROWS; i++) {
    let around = 0;
    const a = [0, 0, 0],
      b = [0, 0, 0];
    for (let c = 0; c < COLS; c++) {
      at(i, c, press + thick, a);
      at(i, (c + 1) % COLS, press + thick, b);
      around += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }
    const t = i / (ROWS - 1),
      profile = lerpList(shape.width, t) / wide,
      open = smooth(0, 0.34, t),
      want = mix(neckLen, chestLen * profile, open),
      limit = material.adjustable ? around * 1.1 : 1e9;
    ease[i] = Math.max(0, Math.min(want, limit) - around) / (2 * Math.PI);
    tight[i] = clamp(1 - want / around, 0, 0.3) / 0.3;
  }
  const calm = (v) => {
    for (let k = 0; k < 3; k++)
      for (let i = 1; i < ROWS - 1; i++) v[i] = (v[i - 1] + v[i] * 2 + v[i + 1]) / 4;
  };
  calm(ease);
  calm(tight);
  // 6. 앞다리 구멍
  const { hole, holes, away } = armholes(body, ROWS, at);
  const p = [0, 0, 0],
    zs = new Float32Array(N);
  for (let e = 0; e < N; e++) zs[e] = at((e / COLS) | 0, e % COLS, 0, p)[2];
  // 7. 두께와 처짐을 더해 옷 겉면을 만든다
  const lift = new Float32Array(N),
    puff = (x, w) => Math.sqrt(clamp(1 - (1 - clamp(x / w, 0, 1)) ** 2, 0, 1));
  for (let e = 0; e < N; e++) {
    const i = (e / COLS) | 0,
      c = e % COLS,
      top = (1 + Math.cos(((c - TOP) / HALF) * Math.PI)) / 2,
      hem = Math.min(lens[c] - down[e], collar ? 1 : down[e] + 0.004),
      edge = Math.min(hem, hole[e]),
      g = (c / COLS) * 2 * Math.PI,
      t = i / (ROWS - 1),
      loose = ease[i];
    const fold =
        Math.min(0.0034, loose * 0.32) *
        (Math.sin(g * 7 + t * 5) * 0.6 + Math.sin(g * 13 - t * 9) * 0.4) *
        clamp(1.2 - top, 0, 1),
      hang = loose * (0.12 + 1.75 * (1 - top) ** 1.2);
    lift[e] =
      press * (1 - 0.45 * tight[i]) +
      thick * (0.35 + 0.65 * puff(edge, 0.011) * (1 - 0.4 * tight[i])) +
      (hang + fold) * clamp(edge / 0.018, 0.35, 1);
  }
  const off = blur(lift, ROWS, COLS, 0.9, 0.9),
    ring0 = Array.from({ length: COLS }, (_, c) => rBody[c] + off[c]);
  // 8. 조각으로 묶는다. 배 가운데(0번 칸)에서 무늬가 갈라지므로 그 칸은 양쪽에 하나씩 둔다
  const parts = [],
    uAt = (c) => 0.5 + ((c < TOP ? -1 : 1) * share(c)) / 2; // 0·1 = 배 가운데, 0.5 = 등 가운데
  const band = (shape.hemBand ?? 0) * backLen,
    rows = (list, uv, extra = {}) => {
      const part = { pos: [], uv: [], edge: [], s: [], c: [], cols: COLS + 1, rows: list.length, ...extra };
      list.forEach((row) => {
        for (let c = 0; c <= COLS; c++) {
          const q = row(c % COLS);
          part.pos.push(...q.p);
          part.edge.push(q.hem, q.hole);
          part.uv.push(c === COLS ? 1 : uAt(c), 1 - uv(q));
          part.s.push(q.s);
          part.c.push(c % COLS);
        }
      });
      parts.push(part);
    };
  const cell = (i) => (c) => {
    const e = i * COLS + c;
    return {
      p: body.place(sAt[e], c, rBody[e] + off[e]),
      hem: 1,
      hole: hole[e],
      d: down[e],
      L: lens[c],
      s: sAt[e],
    };
  };
  const v0 = shape.collar ?? 0,
    vBody = (d) => v0 + (1 - v0) * clamp(d / backLen, 0, 1),
    cut = ROWS - 1 - Math.round((band / backLen) * (ROWS - 1)); // 사진의 위쪽 v0만큼은 세운 목
  const idx = Array.from({ length: ROWS }, (_, i) => i),
    under = (k) => (c) => {
      const e = (ROWS - 1) * COLS + c,
        q = body.place(sAt[e] + 0.004 * k, c, rBody[e] + off[e] - thick * 0.5 * k - 0.0008 * k);
      return { p: q, hem: 1, hole: hole[e], d: lens[c], L: lens[c], s: sAt[e] };
    };
  rows([...idx.slice(0, cut + 1).map(cell), ...(band ? [] : [under(1), under(2)])], (q) => vBody(q.d));
  if (band)
    rows([...idx.slice(cut).map(cell), under(1), under(2)], (q) =>
      vBody(backLen - (q.L - q.d) * Math.min(1, band / ((q.L * (ROWS - 1 - cut)) / (ROWS - 1)))),
    );
  // 목: 세운 목은 위로 올리고, 없으면 끝을 안으로 살짝 접는다
  const NC = 12,
    h1 = collar || 0.004,
    neckRow = (k) => (c) => {
      const f = Math.min(k / NC, 1),
        over = Math.max(0, k - NC),
        s = neck + h1 * f - (over ? h1 * 0.35 * (over / 2) : 0),
        rb = body.read(body.R, Math.min(s, body.total), c),
        inner = rb + press * 0.4 + thick * 0.6,
        free = ring0[c] * (1 - (collar ? 0.1 : 0.03) * f);
      let r = Math.max(inner, free) + (collar ? thick * 0.35 * Math.sin(Math.PI * Math.min(1, f * 1.02)) : 0);
      if (over) r -= thick * (0.55 + 0.55 * over);
      else if (f > 0.85) r -= thick * 0.5 * smooth(0.85, 1, f);
      return { p: body.place(s, c, r), hem: 1, hole: 9, d: -f, L: 1, s: Math.min(s, body.total) };
    };
  rows(
    Array.from({ length: NC + 3 }, (_, k) => neckRow(NC + 2 - k)),
    (q) => (collar ? v0 * clamp(1 + q.d, 0.02, 1) : v0),
  );
  // 소매: 구멍 가장자리의 옷 위에서 시작한다
  const sleeves =
    item.templateType === "tshirt" && size.sleeveCm
      ? holes.map(({ leg, ra, mid, half }) =>
          makeSleeve(
            body,
            leg,
            (g) => {
              const cos = Math.cos(g),
                sin = Math.sin(g),
                k = 1.03 / (Math.abs(sin) ** 2.4 + Math.abs(cos) ** 2.4) ** (1 / 2.4),
                z = leg.z + 0.002 + sin * k * ra,
                x = (mid + cos * k * half) * leg.side;
              let best = 9,
                found = 0;
              for (let e = 0; e < N; e++) {
                if (away[e] * leg.side < 0) continue;
                const d = (zs[e] - z) ** 2 + (away[e] - x) ** 2;
                if (d < best) {
                  best = d;
                  found = e;
                }
              }
              return body.place(sAt[found], found % COLS, rBody[found] + off[found] - thick * 0.5);
            },
            item,
            size,
            backLen,
          ),
        )
      : [];
  sleeves.forEach(({ part }) => parts.push(part));
  // 9. 덮인 자리 표
  const ground = {
    rows: ROWS,
    neck,
    collar,
    thick,
    sAt,
    rBody,
    off,
    down,
    lens,
    hole,
    ring0,
    sleeved: sleeves.length > 0,
  };
  return { parts, cover: { ...coverTube(body, ground), sleeves: sleeves.map((v) => v.covers) } };
}

/** 칸 c에서 from부터 앞뒤 자리 z까지 몸을 따라 잰 길이 */
function lengthTo(body, from, c, off, z) {
  let d = 0,
    p = body.place(from, c, body.read(body.R, from, c) + off).slice();
  for (let s = from; s > 0; s -= 0.002) {
    const q = body.place(s, c, body.read(body.R, s, c) + off).slice();
    d += Math.hypot(q[1] - p[1], q[2] - p[2], q[0] - p[0]);
    p = q;
    if (q[2] < z) break;
  }
  return d;
}
