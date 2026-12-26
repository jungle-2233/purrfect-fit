// 몸통 옷의 겉면을 그릴 조각으로 묶는다: 몸판, 밑단 띠, 목, 소매. 열린 가장자리의 점도 함께 모은다.
import { bindArmholes } from "./binding.js";
import { NECK_SQUASH } from "./body.js";
import { clamp, COLS, smooth } from "./grid.js";
import { attachParts } from "./parts.js";
import { makeSleeve } from "./sleeve.js";

const TOP = COLS / 2; // 등 가운데 칸
const NC = 12; // 목의 줄 수

/**
 * @param cloth tube.js가 만든 겉면. spot(점, 더 띄울 거리, 목 쪽으로 당길 거리) => 자리, sAt = 점마다 몸의 자리, ring = 목솔기의 반지름(헐렁한 옷은 null이고 놓인 자리에서 잰다), arms = 앞다리 구멍(armholes.js)
 * @returns parts: 그릴 조각들(pack.js), rims: 옷이 열린 가장자리의 점들(cloth-grid.js)
 */
export function sew(body, item, size, cloth) {
  const { rows: ROWS, spot, crease, hole, down, share, wants, neck, collar, thick, fabric } = cloth,
    { shape, material } = item,
    S = body.scale,
    trim = [material.trim ? 1 : 0, 0], // 목과 밑단 띠의 결(cloth-shader.js의 aHow)
    parts = [],
    widest = Math.max(...shape.width),
    // 사진의 가로는 줄마다 옷 폭에 맞춰 펴 놓았다. 그래서 사진 속 옷과 견준 둘레로 무늬의 자리를 정한다
    photoWide = (i) => {
      const t = i / (ROWS - 1),
        u = t * (shape.width.length - 1),
        k = Math.min(shape.width.length - 2, u | 0),
        w = shape.width[k] + (shape.width[k + 1] - shape.width[k]) * (u - k),
        profile = Math.max(w / widest, smooth(0.6, 0.75, t) * 0.9),
        { neckCm, chestCm } = fabric.photo;
      return neckCm + (chestCm * profile - neckCm) * smooth(0, 0.34, t);
    },
    ratio = Float32Array.from({ length: ROWS }, (_, i) => (wants[i] * 100) / photoWide(i)),
    uAt = (i, c) => fabric.u(c < TOP ? -1 : 1, share(c), ratio[i] * fabric.photo.chestCm);
  /** list의 줄마다 한 바퀴를 놓는다. 배 가운데(0번 칸)에서 무늬가 갈라지므로 그 칸은 양쪽에 하나씩 둔다 */
  const add = (list, how = [0, 0]) => {
    const part = { pos: [], uv: [], edge: [], s: [], c: [], how, cols: COLS + 1, rows: list.length };
    for (const row of list)
      for (let c = 0; c <= COLS; c++) {
        const q = row(c % COLS),
          u = uAt(q.i, c % COLS);
        part.pos.push(...q.p);
        part.edge.push(q.crease, q.hole);
        part.uv.push(c === COLS ? 1 - u : u, 1 - q.v);
        part.s.push(q.s);
        part.c.push(q.c);
      }
    parts.push(part);
  };
  /** 뼈를 읽을 몸의 자리 */
  const where = (e, p) => {
    if (cloth.sAt) return { s: cloth.sAt[e], c: e % COLS };
    const [s, c] = body.polar(...p);
    return { s: clamp(s, 0, body.total), c: c % COLS };
  };
  const cell =
    (i, v, under = 0) =>
    (c) => {
      const e = i * COLS + c,
        p = spot(e, -(thick * 0.5 + 0.0008) * under, 0.004 * under);
      return { p, i, crease: crease[e], hole: hole[e], v: v(e, i), ...where(e, p) };
    };
  // 1. 몸판과 밑단 띠. 밑단은 끝을 안으로 접는다
  const band = shape.hemBand ?? 0,
    cut = ROWS - 1 - Math.round(band * (ROWS - 1)),
    bodyV = (e) => fabric.v(down[e] * 100),
    bandV = (_, i) => fabric.band((i - cut) / (ROWS - 1 - cut)),
    line = Array.from({ length: ROWS }, (_, i) => i),
    fold = (v) => [cell(ROWS - 1, v, 1), cell(ROWS - 1, v, 2)];
  add([...line.slice(0, cut + 1).map((i) => cell(i, bodyV)), ...(band ? [] : fold(bodyV))]);
  if (band) add([...line.slice(cut).map((i) => cell(i, bandV)), ...fold(bandV)], trim);
  // 2. 목: 세운 목은 위로 올리고, 없으면 끝을 안으로 살짝 접는다
  const room = body.head + 0.003 * S - neck, // 목이 짧으면 세운 목이 턱에 닿기 전에 접힌다
    h1 = collar ? Math.min(collar, Math.max(room, collar * 0.5)) : 0.004,
    ring = Array.from({ length: COLS }, (_, c) => {
      if (cloth.sAt) return { s: neck, c, r: cloth.ring[c] };
      const [s, at, r] = body.polar(...spot(c));
      return { s, c: at, r };
    }),
    neckRow = (k) => (c) => {
      const f = Math.min(k / NC, 1),
        over = Math.max(0, k - NC),
        q = ring[c],
        s = q.s + h1 * f - (over ? h1 * (collar ? 0.8 : 0.35) * (over / 2) : 0),
        on = Math.min(s, body.total),
        inner = body.read(body.R, on, q.c) + body.lay(on, q.c, NECK_SQUASH * 0.6) + thick * 0.6,
        free = q.r * (1 - (collar ? 0.1 : 0.03) * f);
      let r = Math.max(inner, free) + (collar ? thick * 0.35 * Math.sin(Math.PI * Math.min(1, f * 1.02)) : 0);
      if (over) r -= thick * (0.55 + 0.55 * over);
      else if (f > 0.85) r -= thick * 0.5 * smooth(0.85, 1, f);
      return {
        p: body.place(s, q.c, r),
        i: 0,
        crease: 1,
        hole: 9,
        v: fabric.collar(f - over * 0.4),
        s: on,
        c: q.c,
      };
    };
  add(
    Array.from({ length: NC + 3 }, (_, k) => neckRow(NC + 2 - k)),
    collar ? trim : [0, 0],
  );
  // 3. 소매: 구멍 가장자리의 옷 위에서 시작한다
  const sleeves = cloth.sleeved ? makeSleeves(body, item, size, cloth) : [];
  sleeves.forEach((sleeve) => parts.push(...sleeve.parts));
  if (!cloth.sleeved) parts.push(...bindArmholes(body, cloth, material.trim)); // 소매가 없으면 구멍에 테두리를 두른다
  // 4. 열린 가장자리: 밑단, 목 끝, 소매 끝(소매가 없으면 앞다리 구멍)
  const rims = [],
    last = (ROWS - 1) * COLS;
  for (let c = 0; c < COLS; c++) rims.push(...spot(last + c), ...neckRow(NC)(c).p);
  for (const { cuff } of sleeves) for (const q of cuff) rims.push(...q);
  if (!sleeves.length) hole.forEach((d, e) => Math.abs(d) < 0.002 && rims.push(...spot(e)));
  // 5. 모자, 카라, 주머니 같은 부품
  const more = attachParts(body, item.parts, cloth, ring, band);
  return { parts: [...parts, ...more.parts], rims: [...rims, ...more.rims] };
}

function makeSleeves(body, item, size, { spot, arms, thick, fabric }) {
  const { hole, holes, away, along, widen } = arms;
  return holes.map(({ leg, front, back, mid, half }) => {
    // 털이 두꺼운 강아지에게 작은 옷을 입히면 등솔기 쪽에도 along과 away가 같은 칸이 있다. 그 칸을 고르면 소매가 짧아져 사라진다
    let heart = -1; // 이 다리 쪽에서 구멍 가운데에 가장 가까운 칸
    for (let e = 0; e < hole.length; e++)
      if (away[e] * leg.side >= 0 && (heart < 0 || hole[e] < hole[heart])) heart = e;
    const middle = spot(heart, 0),
      // along, away, front, back, half와 spot()의 자리는 모두 m라서 그대로 견준다
      sameHole = (e) => Math.hypot(...spot(e, 0).map((v, i) => v - middle[i])) < front + back + half;
    const ring = (g, wider = 0) => {
      const cos = Math.cos(g),
        sin = Math.sin(g),
        k = (1.03 + wider) / (Math.abs(sin) ** 2.4 + Math.abs(cos) ** 2.4) ** (1 / 2.4),
        y = sin * k * (sin > 0 ? front : back),
        x = (mid + cos * k * half) * leg.side;
      let best = 9,
        found = heart; // 맞는 칸이 없으면 구멍 가운데에 붙인다
      for (let e = 0; e < hole.length; e++) {
        if (away[e] * leg.side < 0 || hole[e] < 0) continue; // 구멍 안쪽 칸에 붙이면 솔기가 벌어진다
        const d = (along[e] - y) ** 2 + (away[e] - x) ** 2;
        if (d < best && sameHole(e)) {
          best = d;
          found = e;
        }
      }
      return spot(found, -thick * 0.5);
    };
    return makeSleeve(body, leg, ring, item, size, fabric, widen);
  });
}
