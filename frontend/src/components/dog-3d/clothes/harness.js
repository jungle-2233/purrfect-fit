// 하네스(가슴줄): 목 끈, 가슴 끈, 등 끈, 가슴 밑 끈으로 몸을 감싸는 틀. 옷처럼 천이 몸을 덮지 않고 끈과 받침만 닿는다.
import { strapOn } from "./buckle.js";
import { clamp, COLS } from "./grid.js";
import { makeRing } from "./hardware.js";
import { landmarks, loopLine, middleLine, skinOf, yokeLine } from "./harness-lines.js";
import { cross } from "./surface.js";
import { move } from "./trims.js";
import { makePanel } from "./panel.js";
import { makePlush } from "./plush.js";
import { makeSolids } from "./solid.js";

const SQUASH = 0.55; // 끈 밑의 털이 눌리고 남는 몫
const RIB = 0.0025; // 끈의 골 하나의 폭(m). 끈이 길어서 점이 너무 많아지지 않게 넓게 잡는다
const TAUT = 1; // 목 끈을 당기는 정도
const METAL = [2.3, 1]; // 둘레가 비치는 쇠(cloth-shader.js의 aHow)
const RIM = 0.007; // 끈의 가장자리를 이만큼마다(m) 적는다

/**
 * @param body makeBody의 결과, size 사이즈표 한 줄. { neckCm, neckMinCm, chestCm, chestMinCm } 줄였다 늘였다 할 수 있는 범위, barCm 등에서 두 끈 사이의 길이, strapMm 끈의 폭
 * @param item.shape.harness {
 *   color 끈의 색, neck·chest·bar·front 끈마다 buckles(buckle.js) 자리 atCm은 끈을 따라 등 가운데에서 잰다(bar와 front는 끈 가운데에서). + share 끈의 절반 길이의 몇 배로 적을 수도 있다,
 *   rings [{ on 끈의 이름, atCm, widthCm, ... hardware.js의 makeRing }] }
 */
export function* makeHarness(body, item, size) {
  const { harness } = item.shape,
    widthM = (size.strapMm ?? 15) / 1000,
    skin = skinOf(body, SQUASH),
    marks = landmarks(body, skin, { barM: size.barCm / 100, widthM, front: harness.frontShare });
  yield;
  const follow = (part, p) => {
      const [s, c] = body.polar(...p);
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
    },
    parts = [],
    rims = [],
    { pad, plate, plush } = harness,
    front = middleLine(skin, 0, marks.belly, marks.chest),
    lines = {
      chest: loopLine(body, skin, marks.back, marks.belly),
      bar: middleLine(skin, COLS / 2, marks.back, marks.nape),
      front,
    };
  yield;
  if (pad) {
    // 받침의 아래쪽(hold)이 가슴 끈에 박혀 있고, 위쪽 모서리(yoke)에서 목 끈이 나온다
    const wideM = size.padCm / 100,
      made = makePanel(body, skin, front, follow, pad, { from: front.long / 2, way: -1, tallM: clamp(front.long / pad.hold, wideM * 0.8, wideM * 1.25), wideM });
    parts.push(made.part);
    rims.push(...made.rims);
    lines.neck = yokeLine(body, skin, marks.nape, made.spot(pad.yoke));
  } else lines.neck = loopLine(body, skin, marks.nape, marks.chest, TAUT, harness.vee);
  if (plate) {
    // 등판은 목 끈보다 머리 쪽으로 lead만큼 나와 있고, hold에서 가슴 끈과 만난다
    const tallM = lines.bar.long / (plate.hold - plate.lead),
      made = makePanel(body, skin, lines.bar, follow, plate, { from: lines.bar.long / 2 + plate.lead * tallM, way: -1, tallM, wideM: size.plateCm / 100, under: false });
    parts.push(made.part);
    rims.push(...made.rims);
  }
  yield;
  for (const [name, line] of Object.entries(lines)) {
    const look = harness[name];
    if (!look) continue;
    const half = line.long / 2,
      buckles = (look.buckles ?? []).map(({ share, ...one }) => (share === undefined ? one : { ...one, atCm: share * half * 100 })),
      liftM = ((pad ?? plate) && name !== "bar" ? ((pad ?? plate).thickMm ?? 3) * 0.75 : name === "bar" || name === "front" ? 1.2 : 0) / 1000, // 곧은 끈은 두르는 끈 위에 박혀 있고, 받침이 있으면 그 위를 지난다
      base = { color: harness.color, widthCm: widthM * 100 * (look.wide ?? 1), rib: RIB },
      made = strapOn(line.ground, follow, { ...base, ...look, buckles, spanM: [-half, half], liftM });
    // 받침의 모서리에서 끈의 끝을 감싼 덧천
    for (const side of look.cuffs ? [1, -1] : [])
      made.push(...strapOn(line.ground, follow, { ...base, color: look.cuffs.color, buckles: [], spanM: [half * (1 - look.cuffs.share), half].map((u) => u * side).sort((a, b) => a - b), liftM: liftM + 0.0014 }));
    for (const part of made) {
      if (part.layer === 0) {
        part.net = true;
        edgesOf(part, rims);
      }
      parts.push(part);
    }
    yield;
  }
  for (const { on, share, atCm = 0, dropMm = 0, ...ring } of harness.rings ?? []) {
    const line = lines[on],
      { p, along, across, out } = line.frame(share === undefined ? atCm / 100 : (share * line.long) / 2),
      way = line.closed ? [across, along] : [along, across], // [몸을 따라 앞뒤, 옆]
      sign = Math.sign(way[0][2]) || 1,
      tail = way[0].map((v) => -v * sign),
      right = way[1];
    parts.push(
      ...makeRing(body, { frame: () => ({ p: p.map((v, k) => v + (tail[k] * dropMm) / 1000), right, tail, out }), point: () => null }, 0, { leatherColor: null, liftMm: 3.4, ...ring }),
    );
  }
  for (const plate of harness.plates ?? []) parts.push(...makePlate(lines[plate.on], follow, plate, widthM));
  if (plush) parts.push(...makePlush(body, plush.list, seatOn(lines[plush.on]), { scale: size.plushScale ?? 1, patch: ([x, y, w, h], u, v) => [x + w * u, 1 - y - h * v] }));
  return { parts, rims, body: { ...body, slim: true } };
}

/** 끈 위에 다는 인형의 자리(plush.js). at = 끈 가운데에서 [오른쪽, 꼬리 쪽] cm, upMm 끈에서 띄운 높이, headDeg 겉으로 선 조각을 머리 쪽으로 눕힌 각도 */
const seatOn = (line) => (piece, scale) => {
  const { p, along, out } = line.frame(0),
    [x, y] = piece.at.map((cm) => (cm * scale) / 100),
    tail = along.map((v) => -v),
    right = cross(along, out),
    [cos, sin] = [Math.cos, Math.sin].map((f) => f(((piece.headDeg ?? 0) * Math.PI) / 180)),
    frame = {
      p: move(p, [right, x], [tail, y], [out, ((piece.upMm ?? 2) * scale) / 1000]),
      right,
      tail: tail.map((v, k) => v * cos + out[k] * sin),
      out: out.map((v, k) => v * cos - tail[k] * sin),
    };
  return { frame, lay: (a, b, high) => move(frame.p, [frame.right, a], [frame.tail, b], [frame.out, high]) };
};

/** 끈에 박은 납작한 이름표 */
function makePlate(line, follow, { atCm = 0, asideCm = 0, longCm, wideCm, mm = 1, color, metal, liftMm = 1.6 }, widthM) {
  const { p, along, across, out } = line.frame(atCm / 100),
    tools = makeSolids({ p: p.map((v, k) => v + (out[k] * (liftMm + 1.2)) / 1000 + across[k] * asideCm * (widthM / 0.015) * 0.01), along, across, out }, follow),
    [l, w] = [longCm / 200, wideCm / 200],
    r = Math.min(l, w) * 0.45,
    outline = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].flatMap(([a, b], n) =>
      [0, 1, 2, 3].map((k) => {
        const g = ((n + k / 3) * Math.PI) / 2;
        return [a * (l - r) + Math.cos(g) * r, b * (w - r) + Math.sin(g) * r];
      }),
    );
  tools.slab(outline, 0, mm / 1000, [...hex(color), 0.5], { soft: mm / 4000, crown: 0 });
  if (metal) for (const part of tools.parts) part.how = METAL;
  return tools.parts;
}
const hex = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);

/** 끈의 양옆을 옷이 열린 가장자리로 적는다 */
function edgesOf({ pos, cols, rows }, rims) {
  let past = 1;
  for (let i = 0; i < rows; i++) {
    const at = (j) => pos.slice((i * cols + j) * 3, (i * cols + j) * 3 + 3),
      [a, b] = [at(0), at(cols - 1)];
    if (i) past += Math.hypot(...a.map((v, k) => v - pos[((i - 1) * cols) * 3 + k]));
    if (past < RIM && i < rows - 1) continue;
    past = 0;
    rims.push(...a, ...b);
  }
}
