// 몸통을 감싸는 옷(조끼, 민소매, 티셔츠)의 틀. 사이즈표의 cm대로 목·가슴·등을 만들고 몸 위에 얹는다.
import { armholes } from "./armholes.js";
import { neckSeam, NECK_SQUASH } from "./body.js";
import { blur, clamp, COLS, mix, smooth } from "./grid.js";
import { makeSleeve } from "./sleeve.js";
import { walk } from "./walk.js";
import { wrinkle } from "./wrinkles.js";

const ROWS = 104; // 목솔기에서 밑단까지
const TOP = COLS / 2; // 등 가운데 칸
const HALF = COLS / 2;
const cm = 0.01;
const BELLY = 0.56; // 배판이 끝나는 자리. 등 길이의 몇 배
const BELLY_MOST = 0.64; // 더 길면 뒷다리에 걸린다
const PUFF = 0.5; // 옷이 넉넉할 때 옷 밑에 남는 털 두께. 서 있던 높이의 몇 배
const SAG = 0.007; // 남는 천이 처지는 한도(m)
const THIGH = 1.1; // 배 쪽 몸이 이만큼 굵어지면 뒷다리가 시작된 것으로 본다
const GIVE = 1.06; // 사이즈표보다 늘어나는 정도

const lerpList = (list, t) => {
  const u = clamp(t, 0, 1) * (list.length - 1),
    i = Math.min(list.length - 2, u | 0);
  return mix(list[i], list[i + 1], u - i);
};

/**
 * @param body makeBody의 결과
 * @param item 상품 자료(item.json)
 * @param size 사이즈표 한 줄. 옷의 실제 치수(cm)
 * @returns parts: 그릴 조각들(pack.js), rims: 옷이 열린 가장자리의 점들(cloth-grid.js)
 */
export function makeTube(body, item, size) {
  const { shape, material } = item,
    S = body.scale,
    thick = (material.thicknessMm ?? 2) / 1000,
    neckLen = size.neckCm * cm,
    chestLen = size.chestCm * cm,
    backLen = size.backCm * cm,
    collar = shape.collar
      ? size.collarCm
        ? size.collarCm * cm
        : (backLen * shape.collar) / (1 - shape.collar)
      : 0; // 표에 목 높이가 없으면 사진 비율로
  // 1. 목솔기 자리: 목 뒤 아래쪽에서 시작해 옷의 목둘레가 들어맞는 곳까지 올라간다
  const neck = neckSeam(body, neckLen, 1.05, collar);
  // 2. 둘레 방향 눈금 a: 등 가운데 0, 배 가운데 1. 가슴 자리에서 잰 길이로 정한다
  const legZ = (body.legs[0].z + body.legs[1].z) / 2;
  let chestS = 0;
  while (body.place(chestS, 0, 0)[2] < legZ - 0.04 * S) chestS += 0.002;
  const ring = Array.from({ length: HALF + 1 }, (_, k) =>
      body.place(chestS, TOP - k, body.read(body.R, chestS, TOP - k) + body.lay(chestS, TOP - k, 0.3)),
    ),
    arc = [0];
  for (let k = 1; k <= HALF; k++)
    arc.push(arc[k - 1] + Math.hypot(...ring[k].map((v, i) => v - ring[k - 1][i])));
  const share = (c) => arc[Math.min(Math.abs(c - TOP), HALF)] / arc[HALF];
  // 3. 밑단 자리. 등은 사이즈표의 길이만큼, 옆은 사진의 밑단 모양대로, 배는 앞다리를 지나 배 가운데까지.
  //    옷은 등의 같은 자리에서 몸을 가로질러 자른 단면을 따라 놓인다
  //    등 길이가 강아지보다 긴 옷은 꼬리 앞에서 멈추고, 남는 길이는 주름이 된다
  const lay = (s, c) => body.lay(s, c, 0.3) + thick,
    backPath = walk(body, TOP, neck, lay),
    backTo = (d) => Math.max(backPath(d), body.tail + 0.003 * S),
    side = lerpList(shape.hem, 1),
    belly = Math.min(size.bellyCm ? size.bellyCm / size.backCm : BELLY, BELLY_MOST),
    legBack = legZ - body.legs[0].half - 0.032 * S;
  let bellyS = backTo(backLen * belly);
  while (bellyS > 0.01 && body.place(bellyS, 0, 0)[2] > legBack) bellyS -= 0.002;
  // 배 쪽 밑단은 뒷다리가 시작되는 자리를 넘지 않는다. 넘으면 허벅지를 덮어 자루처럼 튀어나온다
  const thighAt = (c) => {
    const wide = (s) => body.read(body.R, s, c) + lay(s, c);
    let waist = chestS; // 허리에서 가장 잘록한 자리
    for (let s = chestS; s > 0.06 * S; s -= 0.003) if (wide(s) < wide(waist)) waist = s;
    let s = waist;
    while (s > 0 && wide(s) < wide(waist) * THIGH) s -= 0.002;
    return s;
  };
  const hems = Float32Array.from({ length: COLS }, (_, c) => {
    const a = share(c);
    const hem =
      a < 0.5
        ? backTo(backLen * lerpList(shape.hem, a * 2))
        : mix(backTo(backLen * side), bellyS, smooth(0.5, 0.95, a));
    return mix(hem, Math.max(hem, thighAt(c)), smooth(0.42, 0.56, a));
  });
  // 4. 몸 위에 길이대로 줄을 긋는다
  const N = ROWS * COLS,
    sAt = new Float32Array(N),
    rBody = new Float32Array(N),
    down = new Float32Array(N),
    lens = new Float32Array(COLS);
  const hemLine = blur(hems, 1, COLS, 0, 5);
  for (let c = 0; c < COLS; c++) {
    const path = walk(body, c, neck, lay);
    lens[c] = path.to(share(c) < 0.35 ? hems[c] : hemLine[c]);
    for (let i = 0; i < ROWS; i++) sAt[i * COLS + c] = path((lens[c] * i) / (ROWS - 1));
  }

  const sSoft = blur(sAt, ROWS, COLS, 0, 2);
  for (let e = 0; e < N; e++) {
    sAt[e] = e < COLS ? neck : sSoft[e];
    rBody[e] = body.read(body.R, sAt[e], e % COLS);
    down[e] = (lens[e % COLS] * ((e / COLS) | 0)) / (ROWS - 1);
  }
  // 5. 줄마다 옷 둘레가 들어맞을 때까지 털을 누른다. 다 눌러도 모자라면 꽉 끼는 것이고, 천이 남으면 배 쪽으로 처진다
  const at = (i, c, off, to = [0, 0, 0]) => body.place(sAt[i * COLS + c], c, rBody[i * COLS + c] + off, to),
    around = (i, squash) => {
      let sum = 0;
      const a = [0, 0, 0],
        b = at(i, 0, body.lay(sAt[i * COLS], 0, squash) + thick);
      for (let c = 1; c <= COLS; c++) {
        a.splice(0, 3, ...b);
        const e = i * COLS + (c % COLS);
        at(i, c % COLS, body.lay(sAt[e], c % COLS, squash) + thick, b);
        sum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      }
      return sum;
    },
    squash = new Float32Array(ROWS),
    ease = new Float32Array(ROWS),
    tight = new Float32Array(ROWS),
    wide = Math.max(...shape.width);
  for (let i = 0; i < ROWS; i++) {
    const t = i / (ROWS - 1),
      profile = Math.max(lerpList(shape.width, t) / wide, smooth(0.6, 0.75, t) * 0.9), // 밑단 모서리가 둥글어 좁게 찍힌 것은 둘레가 아니다
      open = smooth(0, 0.34, t),
      want = mix(neckLen, chestLen * profile, open) * GIVE,
      most = mix(NECK_SQUASH, PUFF, smooth(0, 0.16, t)) * mix(1, 0.55, smooth(0.84, 1, t)); // 목과 밑단은 조금 더 눌린다
    const full = around(i, most),
      limit = material.adjustable ? full * 1.06 : 1e9;
    let [low, high] = [0.06, most];
    if (full <= want) low = most;
    else
      for (let k = 0; k < 7; k++) {
        const middle = (low + high) / 2;
        if (around(i, middle) > want) high = middle;
        else low = middle;
      }
    squash[i] = low;
    ease[i] = Math.max(0, Math.min(want, limit) - full) / (2 * Math.PI);
    tight[i] = full > want ? clamp(1 - want / around(i, 0.06), 0, 0.3) / 0.3 : 0;
  }
  const calm = (v) => {
    for (let k = 0; k < 6; k++)
      for (let i = 1; i < ROWS - 1; i++) v[i] = (v[i - 1] + v[i] * 2 + v[i + 1]) / 4;
  };
  calm(squash);
  calm(ease);
  calm(tight);
  // 6. 앞다리 구멍
  const { hole, holes, away, angle } = armholes(body, ROWS, at);
  const p = [0, 0, 0],
    zs = new Float32Array(N);
  for (let e = 0; e < N; e++) zs[e] = at((e / COLS) | 0, e % COLS, 0, p)[2];
  // 7. 두께와 처짐을 더해 옷 겉면을 만든다
  const lift = new Float32Array(N),
    fold = new Float32Array(N),
    puff = (x, w) => Math.sqrt(clamp(1 - (1 - clamp(x / w, 0, 1)) ** 2, 0, 1));
  for (let e = 0; e < N; e++) {
    const i = (e / COLS) | 0,
      c = e % COLS,
      top = (1 + Math.cos(((c - TOP) / HALF) * Math.PI)) / 2,
      hem = Math.min(lens[c] - down[e], collar ? 1 : down[e] + 0.004),
      edge = Math.min(hem, hole[e]),
      loose = SAG * S * (1 - Math.exp(-ease[i] / (SAG * S))), // 아주 남는 천은 다 처지지 않고 주름으로 접힌다
      hang = loose * (0.12 + 1.75 * (1 - top) ** 1.2) * mix(1, 0.35, smooth(0.6, 1, i / (ROWS - 1))); // 밑단은 몸 쪽으로 오므라든다
    fold[e] =
      wrinkle(
        {
          x: ((c < TOP ? -1 : 1) * share(c) * arc[HALF]) / S,
          y: down[e] / S,
          hem: Math.min(lens[c] - down[e], down[e]) / S,
          hole: hole[e] / S,
          angle: angle[e],
          side: share(c),
          loose: loose / S,
        },
        thick,
      ) * S;
    lift[e] =
      body.lay(sAt[e], c, squash[i] * mix(0.75, 1, smooth(0, 0.02, hole[e]))) * (1 - 0.35 * tight[i]) +
      thick * (0.35 + 0.65 * puff(edge, 0.011) * (1 - 0.4 * tight[i])) +
      hang * clamp(edge / 0.018, 0.35, 1);
  }
  // 천은 몸의 오목한 곳까지 따라 들어가지 않고 건너간다. 두꺼운 옷일수록 더 그렇다
  const smoothLift = blur(lift, ROWS, COLS, 0.9, 0.9),
    outer = smoothLift.map((v, e) => v + rBody[e]),
    across = blur(outer, ROWS, COLS, 9, 7),
    stiff = mix(0.45, 0.85, smooth(0.001, 0.006, thick)),
    off = smoothLift.map((v, e) => {
      const edge = Math.min(lens[e % COLS] - down[e], down[e], hole[e]);
      return v + clamp(across[e] - outer[e], 0, 0.007 * S) * stiff * smooth(0, 0.04, edge) + fold[e];
    }),
    calmOff = blur(off, ROWS, COLS, 3, 3),
    crease = off.map((v, e) => clamp(1 + (v - calmOff[e]) * 170, 0.55, 1.06)), // 골에 지는 그늘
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
          part.edge.push(q.crease, q.hole);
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
      crease: crease[e],
      hole: hole[e],
      d: (backLen * i) / (ROWS - 1), // 무늬에서 목솔기부터 잰 길이. 어느 쪽에서나 무늬의 끝이 옷의 밑단에 온다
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
      return { p: q, crease: crease[e], hole: hole[e], d: backLen, s: sAt[e] };
    };
  rows([...idx.slice(0, cut + 1).map(cell), ...(band ? [] : [under(1), under(2)])], (q) => vBody(q.d));
  if (band)
    rows([...idx.slice(cut).map(cell), under(1), under(2)], (q) =>
      vBody(backLen - (backLen - q.d) * Math.min(1, band / ((backLen * (ROWS - 1 - cut)) / (ROWS - 1)))),
    );
  // 목: 세운 목은 위로 올리고, 없으면 끝을 안으로 살짝 접는다
  const NC = 12,
    room = body.head + 0.003 * S - neck, // 목이 짧으면 세운 목이 턱에 닿기 전에 접힌다
    h1 = collar ? Math.min(collar, Math.max(room, collar * 0.5)) : 0.004,
    neckRow = (k) => (c) => {
      const f = Math.min(k / NC, 1),
        over = Math.max(0, k - NC),
        s = neck + h1 * f - (over ? h1 * (collar ? 0.8 : 0.35) * (over / 2) : 0),
        rb = body.read(body.R, Math.min(s, body.total), c),
        inner = rb + body.lay(Math.min(s, body.total), c, NECK_SQUASH * 0.6) + thick * 0.6,
        free = ring0[c] * (1 - (collar ? 0.1 : 0.03) * f);
      let r = Math.max(inner, free) + (collar ? thick * 0.35 * Math.sin(Math.PI * Math.min(1, f * 1.02)) : 0);
      if (over) r -= thick * (0.55 + 0.55 * over);
      else if (f > 0.85) r -= thick * 0.5 * smooth(0.85, 1, f);
      return { p: body.place(s, c, r), crease: 1, hole: 9, d: -f, s: Math.min(s, body.total) };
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
                if (away[e] * leg.side < 0 || hole[e] < 0) continue; // 구멍 안쪽 칸에 붙이면 솔기가 벌어진다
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
  // 9. 열린 가장자리: 밑단, 목 끝, 소매 끝(소매가 없으면 앞다리 구멍)
  const rims = [];
  for (let c = 0; c < COLS; c++) rims.push(...cell(ROWS - 1)(c).p, ...neckRow(NC)(c).p);
  for (const { cuff } of sleeves) for (const q of cuff) rims.push(...q);
  if (!sleeves.length)
    for (let e = 0; e < N; e++) if (Math.abs(hole[e]) < 0.002) rims.push(...cell((e / COLS) | 0)(e % COLS).p);
  return { parts, rims };
}
