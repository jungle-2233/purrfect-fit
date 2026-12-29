// 몸통을 감싸는 옷(조끼, 민소매, 티셔츠)의 틀. 사이즈표의 cm대로 목·가슴·등을 만들고 몸 위에 얹는다.
import { armholes } from "./armholes.js";
import { girthAt, neckSeam, NECK_SQUASH } from "./body.js";
import { bellyLine, FLAT, pressBy, PUFF } from "./ease.js";
import { makeFabric, profileOf } from "./fabric.js";
import { blur, clamp, COLS, mix, smooth } from "./grid.js";
import { hemsOf } from "./hems.js";
import { joined } from "./legs.js";
import { flatten, seamColumn } from "./pattern.js";
import { makeRelief } from "./relief.js";
import { unroll } from "./unroll.js";
import { emptyFrom, keepScale, matchArm, openUp, readOpen, readRelief } from "./wrap.js";
import { halfCut, hangLoose, spareCloth, trunkGirth } from "./loose.js";
import { dents, softness, squeeze } from "./squeeze.js";
import { sew } from "./tube-parts.js";
import { walk } from "./walk.js";
import { wrinkle } from "./wrinkles.js";

const ROWS = 104; // 목솔기에서 밑단까지
const TOP = COLS / 2; // 등 가운데 칸
const HALF = COLS / 2;
const cm = 0.01;
const SKIRT = 0.8; // 표의 등 길이에 들어 있는 치맛단의 몫. 나머지는 옆으로 늘어진다
const SLIVER = 0.004; // 트인 자리와 앞다리 구멍 사이에 이 두 배(m)보다 가늘게 남은 천은 없는 것으로 본다
const GROOVE = 0.0005; // 옆솔기가 들어간 깊이(m)
const GIVE = 1.05; // 목둘레가 사이즈표보다 늘어나는 정도

/**
 * @param body makeBody의 결과
 * @param item 상품 자료(item.json)
 * @param size 사이즈표 한 줄. 옷의 실제 치수(cm)
 * 오래 걸려서 중간중간 쉰다(turns.js).
 * @returns parts: 그릴 조각들(pack.js), rims: 옷이 열린 가장자리의 점들(cloth-grid.js), body: 옷에 눌린 몸(squeeze.js). legged = 뒷다리까지 덮는 옷인지
 */
export function* makeTube(body, item, size) {
  const { share: apron } = item.parts?.skirt ?? {};
  if (apron) item = { ...item, parts: { ...item.parts, skirt: { ...item.parts.skirt, lengthCm: apron * size.backCm } } }; // 등 길이의 몫으로 적힌 치마
  const { shape, material } = item,
    S = body.scale,
    thick = (material.thicknessMm ?? 2) / 1000,
    chestLen = size.chestCm * cm,
    skirt = (item.parts?.skirt?.lengthCm ?? 0) * SKIRT * cm,
    backLen = size.backCm * cm - skirt, // 치마가 있으면 몸판은 그만큼 짧다
    collar = size.collarCm
      ? size.collarCm * cm
      : shape.collar
        ? (backLen * shape.collar) / (1 - shape.collar)
        : 0, // 표에 목 높이가 없으면 사진 비율로
    quilted = makeRelief(item.relief),
    sleeved = item.templateType !== "vest" && size.sleeveCm > 0;
  // 1. 목솔기 자리: 목 뒤 아래쪽에서 시작해 옷의 목둘레가 들어맞는 곳까지 올라간다.
  //    어깨끈 옷은 목이 깊이 파여서 끈이 목 아래쪽에 걸린다
  const neck = neckSeam(body, shape.open ? 9 : size.neckCm * cm, GIVE, collar),
    neckLen = Math.max(size.neckCm * cm, shape.open ? girthAt(body, neck, NECK_SQUASH) : 0);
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
  // 3. 밑단 자리(hems.js)
  const lay = (s, c) => body.lay(s, c, 0.3) + thick,
    backPath = walk(body, TOP, neck, lay),
    trunk = trunkGirth(body, chestS, thick),
    over = chestLen - trunk, // 가슴에서 남는 둘레
    { side, rise, bellyPart, rump, hemLen, freeHems, hems } = hemsOf(body, { shape, size, share, lay, backPath, backLen, skirt, over, chestS, legZ });
  // 4. 몸 위에 길이대로 줄을 긋는다
  const N = ROWS * COLS,
    sAt = new Float32Array(N),
    rBody = new Float32Array(N),
    down = new Float32Array(N),
    lens = new Float32Array(COLS), // 몸에 놓이는 길이
    cut = new Float32Array(COLS), // 재단한 길이
    legPath = new Float32Array(COLS); // 목솔기에서 앞다리까지 몸을 따라 잰 길이
  const hemLine = blur(hems, 1, COLS, 0, 5);
  for (let c = 0; c < COLS; c++) {
    const path = walk(body, c, neck, lay);
    lens[c] = path.to(share(c) < 0.35 ? hems[c] : hemLine[c]);
    // 재단한 길이. 옆은 엉덩이를 지나서도 이어지고, 배는 강아지의 배판에 등이 더 긴 만큼을 더한다.
    // 등 가운데는 꼬리 앞에서 끝나고, 꼬리의 양옆으로 갈수록 길어진다
    const a = share(c),
      free = path.to(freeHems[c]) + Math.max(0, hemLen(a) - backPath.to(freeHems[c])),
      longer =
        lens[c] + Math.max(0, backLen - backPath.to(rump(0))) * mix(side, bellyPart, rise(a)),
      whole = mix(free, longer, smooth(0.42, 0.56, a));
    cut[c] = Math.max(lens[c], mix(lens[c], whole, smooth(0.03, 0.42, a)));
    legPath[c] = path.to(chestS);
    for (let i = 0; i < ROWS; i++) sAt[i * COLS + c] = path((lens[c] * i) / (ROWS - 1));
  }

  yield;
  const sSoft = blur(sAt, ROWS, COLS, 0, 2);
  for (let e = 0; e < N; e++) {
    sAt[e] = e < COLS ? neck : sSoft[e];
    rBody[e] = body.read(body.R, sAt[e], e % COLS);
    down[e] = (lens[e % COLS] * ((e / COLS) | 0)) / (ROWS - 1);
  }
  // 5. 줄마다 남거나 모자라는 천. 사이즈표와 같은 기준으로 가슴과 목을 비교해 털이 눌리는 정도를 정한다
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
    chest = body.fit.measured.chestCm * cm,
    neckEase = Math.min(0, neckLen * GIVE - girthAt(body, neck, NECK_SQUASH)), // 목이 남으면 목솔기가 내려와 맞는다
    squash = new Float32Array(ROWS),
    tight = new Float32Array(ROWS),
    wants = new Float32Array(ROWS), // 줄마다 옷의 둘레(m)
    fulls = new Float32Array(ROWS), // 줄마다 털 위로 잰 몸 둘레
    bare = new Float32Array(ROWS), // 줄마다 털을 다 눌렀을 때의 몸 둘레
    [slimNeck, slimTrunk] = [girthAt(body, neck, FLAT), chest + 2 * Math.PI * (0.0022 + thick / 2)];
  for (let i = 0; i < ROWS; i++) {
    const t = i / (ROWS - 1),
      profile = profileOf(shape.width, t),
      open = smooth(0, 0.34, t),
      most = mix(NECK_SQUASH, PUFF, smooth(0, 0.16, t)) * mix(1, 0.55, smooth(0.84, 1, t)), // 목과 밑단은 조금 더 눌린다
      press = pressBy(mix(neckEase, chestLen - chest, open), chest);
    wants[i] = mix(neckLen, chestLen * profile, open);
    fulls[i] = around(i, most);
    squash[i] = Math.min(most, press.squash);
    tight[i] = press.tight;
    bare[i] = Math.min(around(i, FLAT), mix(slimNeck, slimTrunk, open));
  }
  yield;
  const deep = dents(wants, bare, S);
  // 6. 앞다리 구멍
  const spare = spareCloth(wants, fulls, trunk),
    grow = Math.max(1, chestLen / trunk),
    flat = armholes(body, { rows: ROWS, at, down, backLen }),
    // 어깨끈 사이처럼 옷감이 없는 자리도 앞다리 구멍과 같은 방법으로 비운다
    openAt = shape.open ? readOpen(shape.open) : null,
    unrolled = (on, hole) =>
      unroll(
        { rows: ROWS, at: on, hole, share },
        { hemAt: hemLen, sideLen: backLen * side, leg: shape.fabric.wrap.leg, free: shape.fabric.wrap.whole || shape.fabric.wrap.free, open: !!openAt },
      ),
    openRow = !openAt
      ? null
      : shape.fabric.wrap?.flat
        ? unrolled((i, c) => at(i, c, lay(sAt[i * COLS + c], c)), flat.hole)
        : matchArm({ rows: ROWS, hole: flat.hole, share }, shape.fabric.wrap?.arm),
    empty = openAt ? emptyFrom(openAt, openRow, { rows: ROWS, share, chestLen }) : null,
    hollow = (hole, on) => (empty ? openUp(hole, empty, ROWS, on, SLIVER * S) : hole);
  flat.hole = hollow(flat.hole, (i, c) => at(i, c, thick));
  yield;
  // 7. 두께를 더해 몸에 얹힌 옷 겉면을 만든다
  const lift = new Float32Array(N),
    fold = new Float32Array(N),
    puff = (x, w) => Math.sqrt(clamp(1 - (1 - clamp(x / w, 0, 1)) ** 2, 0, 1));
  for (let e = 0; e < N; e++) {
    const i = (e / COLS) | 0,
      c = e % COLS,
      hem = Math.min(lens[c] - down[e], collar ? 1 : down[e] + 0.004),
      edge = Math.min(hem, flat.hole[e]);
    lift[e] =
      body.lay(sAt[e], c, squash[i] * mix(0.75, 1, smooth(0, 0.02, flat.hole[e]))) * (1 - 0.35 * tight[i]) -
      deep[i] * softness(share(c)) +
      thick * (0.35 + 0.65 * puff(edge, 0.011) * (1 - 0.4 * tight[i]));
  }
  // 천은 몸의 오목한 곳까지 따라 들어가지 않고 건너간다. 두꺼운 옷일수록 더 그렇다
  const smoothLift = blur(lift, ROWS, COLS, 0.9, 0.9),
    outer = smoothLift.map((v, e) => v + rBody[e]),
    across = blur(outer, ROWS, COLS, 9, 7),
    stiff = mix(0.45, 0.85, smooth(0.001, 0.006, thick)),
    belly = blur(bellyLine(outer, down, { rows: ROWS, share, tight }), ROWS, COLS, 2, 3),
    snug = smoothLift.map((v, e) => {
      const edge = Math.min(lens[e % COLS] - down[e], down[e], flat.hole[e]);
      return (
        v + Math.max(belly[e], clamp(across[e] - outer[e], 0, 0.007 * S) * stiff * smooth(0, 0.04, edge))
      );
    });
  // 8. 큰 옷은 재단한 길이 그대로 걸쳐져 배와 옆, 엉덩이로 늘어진다
  const loose = Math.max(...spare) > 0,
    long = loose ? cut : lens,
    reach = loose ? down.map((v, e) => (v * cut[e % COLS]) / lens[e % COLS]) : down, // 점마다 목솔기에서 잰 옷감의 길이
    hung = loose
      ? yield* hangLoose(body, {
          rows: ROWS,
          base: (i, c) => at(i, c, snug[i * COLS + c]),
          share,
          lens,
          cut,
          arm: legPath,
          grow: Math.max(1, backLen / backPath.to(rump(0))),
          wants,
          over,
          squash,
          thick,
          item,
          hole: (on) => armholes(body, { rows: ROWS, at: on, down: reach, backLen, fitted: flat, grow }),
        })
      : null,
    arms = hung?.arms ?? flat,
    angle = arms.angle,
    placed = hung
      ? (i, c) => hung.pos.slice((i * COLS + (c % COLS)) * 3, (i * COLS + (c % COLS)) * 3 + 3)
      : (i, c) => at(i, c, snug[i * COLS + c]),
    hole = hung ? hollow(arms.hole, placed) : arms.hole,
    armIn = empty
      ? openRow
      : shape.fabric.wrap?.flat
        ? unrolled(placed, hole)
        : shape.fabric.wrap && !shape.fabric.wrap.arm
          ? keepScale({ lens: long, real: shape.fabric.wrap.whole ? () => backLen : hemLen, share })
          : matchArm({ rows: ROWS, hole, share }, shape.fabric.wrap?.arm),
    puffed = item.relief?.map ? readRelief(item.relief) : null,
    seam = seamColumn(flat, ROWS),
    // 큰 옷의 옷본은 맞는 옷의 옷본을 치수만큼 키운 것이다. 등 가운데에서 꼬리에 걸려 남는 천은 접힌 주름이 되어 무늬가 촘촘해진다
    grew = long[TOP - seam] / lens[TOP - seam],
    graded = { share, cut: lens.map((v) => v * grew) },
    onPattern = flatten({
      rows: ROWS,
      at: (i, c) => at(i, c, snug[i * COLS + c]),
      grew,
      wants: loose ? wants.map((want, i) => halfCut(i / (ROWS - 1), want, graded) * 2) : wants,
      seam,
      open: (i) => flat.hole[i * COLS + TOP - seam] < 0,
    }),
    /** 옆솔기에서 천 두 장이 맞물려 들어간 골(0~1) */
    seamed = (e) => Math.exp(-(((Math.abs((e % COLS) - TOP) - seam) / 0.7) ** 2)) * smooth(0, 0.004, hole[e]);
  yield;
  for (let e = 0; e < N; e++) {
    const c = e % COLS,
      i = (e / COLS) | 0,
      side = (c < TOP ? -1 : 1) * share(c),
      k = Math.abs(c - TOP),
      [x, y] = onPattern(i, k, k > seam),
      edge = Math.min(long[c] - reach[e], reach[e] + 0.004, hole[e]); // 가장 가까운 가장자리까지의 거리
    fold[e] =
      (puffed ? puffed(armIn(i / (ROWS - 1), share(c)), side) : quilted(c < TOP ? -x : x, y)) * smooth(0, 0.009, edge) * (1 - 0.5 * tight[i]) +
      wrinkle(
        {
          half: arc[HALF] / S,
          y: reach[e] / S,
          hem: Math.min(long[c] - reach[e], reach[e]) / S,
          hole: hole[e] / S,
          angle: angle[e],
          side,
          loose: (spare[i] * 0.25) / S,
          tight: tight[i],
        },
        thick,
      ) *
        S -
      seamed(e) * GROOVE;
  }
  const off = hung ? fold : snug.map((v, e) => v + fold[e]),
    calmOff = blur(off, ROWS, COLS, 3, 3),
    crease = off.map((v, e) => clamp(1 + (v - calmOff[e]) * 170, 0.55, 1.06) * (1 - 0.2 * seamed(e))), // 골에 지는 그늘
    ring0 = Array.from({ length: COLS }, (_, c) => rBody[c] + off[c]);
  // 9. 옷 겉면의 점. extra만큼 겉으로 더 띄우고 up만큼 목 쪽으로 당긴다
  const spot = hung
    ? (e, extra = 0) => [0, 1, 2].map((k) => hung.pos[e * 3 + k] + hung.nor[e * 3 + k] * (off[e] + extra))
    : (e, extra = 0, up = 0) => body.place(sAt[e] + up, e % COLS, rBody[e] + off[e] + extra);
  yield;
  const dressed = squeeze(body, {
    deep,
    share,
    rows: ROWS,
    sAt,
    hole: sleeved ? null : flat.hole,
    top: neck + (collar ? Math.min(collar, Math.max(0, body.head - neck)) : 0),
    legged: shape.legs ? joined : undefined,
  });
  yield;
  const sewn = sew(dressed, item, size, {
    rows: ROWS,
    tight: tight[ROWS >> 1],
    pattern: { seam, flat: onPattern },
    armIn,
    spot,
    sAt: hung ? null : sAt,
    ring: ring0,
    crease,
    hole,
    arms,
    down: reach,
    lens: long,
    share,
    wants,
    neck,
    collar,
    thick,
    sleeved,
    fabric: makeFabric(shape, size, item.points, item.relief),
  });
  return { ...sewn, body: { ...dressed, legged: Boolean(shape.legs), hooded: Boolean(item.parts?.hood?.worn) } };
}
