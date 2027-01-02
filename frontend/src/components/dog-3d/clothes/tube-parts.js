// 몸통 옷의 겉면을 그릴 조각으로 묶는다: 몸판, 밑단 띠, 목, 소매. 열린 가장자리의 점도 함께 모은다.
import { bindArmholes } from "./binding.js";
import { NECK_SQUASH } from "./body.js";
import { clamp, COLS, mix, smooth } from "./grid.js";
import { lineEdges } from "./lining.js";
import { attachParts } from "./parts.js";
import { bindEdge } from "./piping.js";
import { bodySeams } from "./seams.js";
import { joined, makeLegs } from "./legs.js";
import { makeSleeves } from "./sleeve.js";
import { stitchOf } from "./stitches.js";
import { minus, unit } from "./surface.js";

const TOP = COLS / 2; // 등 가운데 칸
const NC = 12; // 목의 줄 수
const TALL = 0.08; // 접힌 목이 서는 가장 큰 높이. 큰 옷의 긴 목은 이보다 더 서지 못하고 흘러내린다. 다 세우면 얼굴을 덮는다
const SINK = 0.006; // 모자 밑의 목솔기를 가라앉히는 깊이(m). 그대로 두면 몸판이 모자 안감 위로 테처럼 비친다
const SKIN = 0.0015; // 가라앉힌 천과 살 사이에 남길 틈(m)
const HOODED = [60, 68]; // 모자가 덮는 칸이 등 가운데에서 여기까지다(hood.js의 REACH)
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

/**
 * @param cloth tube.js가 만든 겉면. spot(점, 더 띄울 거리, 목 쪽으로 당길 거리) => 자리, sAt = 점마다 몸의 자리, ring = 목솔기의 반지름(헐렁한 옷은 null이고 놓인 자리에서 잰다), arms = 앞다리 구멍(armholes.js)
 * @returns parts: 그릴 조각들(pack.js), rims: 옷이 열린 가장자리의 점들(cloth-grid.js)
 */
export function sew(body, item, size, cloth) {
  const { rows: ROWS, spot, crease, hole, share, wants, neck, collar, thick, fabric } = cloth,
    { shape, material } = item,
    S = body.scale,
    trim = [material.trim ? 1 : 0, 0], // 목과 밑단 띠의 결(cloth-shader.js의 aHow)
    parts = [],
    { flat, seam } = cloth.pattern,
    // 옆솔기에서 무늬가 갈라지므로 그 칸은 양쪽 판에 하나씩 둔다. 배 가운데(0번 칸)에도 처음과 끝에 하나씩 있다
    lanes = [
      ...range(0, TOP - seam).map((c) => ({ c, under: true })),
      ...range(TOP - seam, TOP + seam).map((c) => ({ c, under: false })),
      ...range(TOP + seam, COLS).map((c) => ({ c, under: true })),
    ],
    twins = [
      [TOP - seam, TOP - seam + 1],
      [TOP + seam + 1, TOP + seam + 2],
    ], // 같은 자리에 겹쳐 있는 칸
    bellyWide = Math.max(...range(0, ROWS - 1).map((i) => flat(i, seam, true)[0])) * 100,
    /** 옷본의 자리(m). x는 등 가운데(배판은 배 가운데)에서 옆으로 잰다 */
    onPattern = (i, { c, under }) => {
      const [x, y] = flat(i, Math.abs(c - TOP), under);
      return [c < TOP ? -x : x, y];
    },
    /** 몸판의 무늬. 옷본에서 읽는다 */
    sheet = (i, lane) => {
      // 옆모습 사진으로 만든 무늬는 겉면의 비율(목 ~ 밑단, 등 ~ 배)로 바로 읽는다
      if (fabric.photo.wrap) return fabric.wrap(cloth.armIn(i / (ROWS - 1), share(lane.c)), (lane.c < TOP ? -1 : 1) * share(lane.c));
      const [x, y] = onPattern(i, lane).map((v) => v * 100);
      return lane.under
        ? fabric.belly(x, y, bellyWide, flat(i, seam, true)[0] * 100, i / (ROWS - 1))
        : fabric.back(x, y);
    },
    /** 띠처럼 한 바퀴를 두르는 천의 가로 */
    around = (i, c) =>
      fabric.back(
        (c < TOP ? -1 : 1) * share(c) * wants[i] * 50,
        (i / (ROWS - 1)) * fabric.photo.backCm * fabric.scale,
      )[0];
  /** list의 줄마다 한 바퀴를 놓는다 */
  const add = (list, how = [0, 0], sewn = []) => {
    const part = {
      pos: [],
      uv: [],
      edge: [],
      s: [],
      c: [],
      how,
      cols: lanes.length,
      rows: list.length,
      twins,
      sewn,
      net: true,
    };
    for (const row of list)
      for (const lane of lanes) {
        const q = row(lane.c % COLS);
        part.pos.push(...q.p);
        part.edge.push(q.crease, q.hole);
        part.uv.push(...(q.v === undefined ? sheet(q.i, lane) : [around(q.i, lane.c), q.v]));
        part.s.push(q.s);
        part.c.push(q.c);
      }
    parts.push(part);
  };
  /** 모자 밑이라서 가라앉히는 몫(0~1). down = 목솔기에서 내려온 길이(m). 모자처럼 등 가운데에서 가장 길고 목 앞으로 갈수록 짧다 */
  const sunk = (c, down) => {
    if (!item.parts?.hood || item.parts.hood.worn || collar) return 0;
    const far = Math.abs(c - TOP),
      long = mix(0.045, 0.012, Math.min(1, far / HOODED[1]) ** 2);
    return (1 - smooth(...HOODED, far)) * (1 - smooth(long * 0.4, long, down));
  };
  /** 점 e를 가라앉히는 깊이(m). 살 밑으로 들어가면 그 자리의 털이 모자 밑으로 길게 빠져나오므로 살 위에서 멈춘다 */
  const sink = (e) => {
    const c = e % COLS,
      much = sunk(c, (((e / COLS) | 0) / (ROWS - 1)) * cloth.lens[c]);
    if (!much) return 0;
    const [s, at, r] = body.polar(...spot(e));
    return much * clamp(r - body.read(body.R, clamp(s, 0, body.total), at % COLS) - SKIN, 0, SINK);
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
        low = (thick * 0.5 + 0.0008) * under + sink(e),
        p = spot(e, -low, 0.004 * under);
      return { p, i, crease: crease[e], hole: hole[e], v: v?.(i), ...where(e, p) };
    };
  // 1. 목 시보리(사진에 찍혔을 때), 몸판, 밑단 띠. 밑단은 끝을 안으로 접는다
  const band = shape.hemBand ?? 0,
    first = Math.round((fabric.neckTrim / cloth.lens[TOP]) * (ROWS - 1)),
    cut = ROWS - 1 - Math.round(band * (ROWS - 1)),
    trimV = (i) => fabric.trimRow(i / first),
    bandV = (i) => 1 - fabric.band((i - cut) / (ROWS - 1 - cut)),
    fold = (v) => [cell(ROWS - 1, v, 1), cell(ROWS - 1, v, 2)];
  if (first) add(range(0, first).map((i) => cell(i, trimV)));
  const seams = bodySeams({
    lanes,
    rows: ROWS,
    long: cloth.lens,
    breaks: twins.map(([, second]) => second),
    from: first,
    to: cut,
    folded: { neck: !first && !collar, hem: !band },
    flat: (i, j) => onPattern(i, lanes[j]),
    relief: item.relief,
    look: stitchOf(material),
  });
  add([...range(first, cut).map((i) => cell(i)), ...(band ? [] : fold())], [0, 0], seams);
  if (band) add([...range(cut, ROWS - 1).map((i) => cell(i, bandV)), ...fold(bandV)], trim);
  // 2. 목: 세운 목은 위로 올리고, 없으면 끝을 안으로 살짝 접는다
  const room = body.head + 0.003 * S - neck, // 목이 짧으면 세운 목이 턱에 닿기 전에 접힌다
    h1 = collar ? Math.min(collar, Math.max(room, Math.min(collar * 0.5, TALL * S))) : 0.004,
    ring = Array.from({ length: COLS }, (_, c) => {
      const low = sink(c);
      if (cloth.sAt) return { s: neck, c, r: cloth.ring[c], low };
      const [s, at, r] = body.polar(...spot(c));
      return { s, c: at, r, low };
    }),
    neckRow = (k) => (c) => {
      const f = Math.min(k / NC, 1),
        over = Math.max(0, k - NC),
        q = ring[c],
        flat = sunk(c, 0),
        s = q.s + h1 * (1 - flat) * f - (over ? h1 * (collar ? 0.8 : 0.35) * (over / 2) : 0),
        on = Math.min(s, body.total),
        inner = body.read(body.R, on, q.c) + body.lay(on, q.c, NECK_SQUASH * 0.6) + thick * 0.6,
        free = q.r * (1 - (collar ? 0.1 : 0.03) * f);
      let r = Math.max(inner, free) + (collar ? thick * 0.35 * Math.sin(Math.PI * Math.min(1, f * 1.02)) : 0);
      if (over) r -= thick * (0.55 + 0.55 * over);
      else if (f > 0.85) r -= thick * 0.5 * smooth(0.85, 1, f);
      r = mix(q.r, r, smooth(0, 0.25, f) * (1 - flat)) - q.low; // 목솔기에서는 몸판과 딱 이어진다
      return {
        p: body.place(s, q.c, r),
        i: 0,
        crease: 1,
        hole: 9,
        v: 1 - fabric.collar(f - over * 0.4),
        s: on,
        c: q.c,
      };
    };
  add(
    Array.from({ length: NC + 3 }, (_, k) => neckRow(NC + 2 - k)),
    collar ? trim : [0, 0],
  );
  // 다른 색 테두리: 목 끝과 밑단
  const { neck: neckBind, hem: hemBind } = shape.bind ?? {},
    loop = (edge, back) => Array.from({ length: COLS }, (_, c) => ({ ...edge(c), back: back(c) })),
    neckEnd = neckRow(NC),
    neckIn = neckRow(NC - 3),
    lastRow = (ROWS - 1) * COLS;
  if (neckBind) {
    const line = loop((c) => { const { p, s, c: at } = neckEnd(c); return { edge: p, s, c: at }; }, (c) => neckIn(c).p);
    parts.push(bindEdge(line, neckBind, S));
  }
  if (hemBind) {
    const line = loop((c) => ({ edge: spot(lastRow + c), none: Boolean(shape.legs) && joined(c), ...where(lastRow + c, spot(lastRow + c)) }), (c) => spot(lastRow - 4 * COLS + c));
    parts.push(bindEdge(line, hemBind, S));
  }
  // 3. 소매: 구멍 가장자리의 옷 위에서 시작한다
  const sleeves = cloth.sleeved ? makeSleeves(body, item, size, cloth) : [];
  sleeves.forEach((sleeve) => parts.push(...sleeve.parts));
  const legs = shape.legs ? makeLegs(body, item, size, cloth, shape.legs) : []; // 올인원의 뒷다리
  legs.forEach((leg) => parts.push(...leg.parts));
  if (!cloth.sleeved && !shape.open) parts.push(...bindArmholes(body, cloth, material.trim, shape.bind?.arm?.color)); // 소매가 없으면 구멍에 테두리를 두른다
  if (item.parts?.lining) {
    const at = (e) => { const p = spot(e), q = spot(e, 0.004); return { p, up: q.map((v, k) => v - p[k]), ...where(e, p) }; },
      each = (row) => Array.from({ length: COLS }, (_, c) => row(c)),
      neckRows = range(0, NC).map((k) => each(neckRow(NC - k))),
      below = range(1, 16).map((i) => each((c) => at(i * COLS + c))), // 목이 짧으면 털 띠가 몸판까지 내려온다
      hemRows = range(0, 24).map((k) => each((c) => ({ ...at(lastRow - k * COLS + c), none: Boolean(shape.legs) && joined(c) })));
    parts.push(...lineEdges(body, { neck: [...neckRows, ...below], hem: hemRows }, cloth, item.parts.lining));
  }
  // 4. 열린 가장자리: 밑단, 목 끝, 소매 끝(소매가 없으면 앞다리 구멍)
  const rims = [],
    last = (ROWS - 1) * COLS;
  for (let c = 0; c < COLS; c++) {
    if (!legs.length || !joined(c)) rims.push(...spot(last + c));
    rims.push(...neckRow(NC)(c).p);
  }
  for (const { cuff } of sleeves) for (const q of cuff) rims.push(...q);
  for (const leg of legs) for (const q of leg.rims) rims.push(...q);
  if (!sleeves.length) hole.forEach((d, e) => Math.abs(d) < 0.002 && rims.push(...spot(e)));
  // 5. 모자, 카라, 주머니 같은 부품
  const more = attachParts(body, item.parts, { ...cloth, sleeves, neckCloth: collar && (item.parts?.raised || item.parts?.zipper?.neck) ? neckCloth(body, neckRow, cloth) : null }, ring, band);
  return { parts: [...parts, ...more.parts], rims: [...rims, ...more.rims] };
}

/** 세운 목의 겉면. 목 끝이 첫 줄, 목솔기가 마지막 줄이다. 몸판의 겉면(tube.js)과 같은 모양으로 적어 surface.js가 읽는다 */
function neckCloth(body, neckRow, { share }) {
  const grid = range(0, NC).map((k) => range(0, COLS - 1).map((c) => neckRow(NC - k)(c))),
    far = (a, b) => Math.hypot(...a.p.map((v, k) => v - b.p[k]));
  return {
    rows: NC + 1,
    share,
    spot(e, up = 0) {
      const { p, s, c } = grid[(e / COLS) | 0][e % COLS];
      if (!up) return p;
      const out = unit(minus(p, body.place(s, c, 0)));
      return p.map((v, k) => v + out[k] * up);
    },
    lens: Float32Array.from({ length: COLS }, (_, c) => range(1, NC).reduce((sum, k) => sum + far(grid[k][c], grid[k - 1][c]), 0)),
    wants: Float32Array.from(grid, (row) => row.reduce((sum, q, c) => sum + far(q, row[(c + 1) % COLS]), 0)),
    hole: new Float32Array((NC + 1) * COLS).fill(9),
  };
}
