// 솜이 들어 튀어나온 조각: 날개, 방울, 동물 얼굴 가방, 꼬리 장식. 납작한 그림이던 것을 사진의 테두리대로 부풀린다.
// 종류마다 코드를 따로 두지 않는다. 테두리, 두께, 옷에서 일어선 각도만 상품에 적으면 처음 보는 장식도 같은 코드로 만든다.
import { clamp, COLS, smooth } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart, move, rgb } from "./trims.js";

const AROUND = 48; // 테두리를 나눈 수
const FAR = [0, 0.3, 0.55, 0.74, 0.88, 0.96, 1]; // 가운데 0 ~ 테두리 1을 나눈 자리
const ROUND = 14; // 방울을 위아래로 나눈 수
const SUNK = 0.0008; // 얹힌 조각의 테두리를 옷감 속으로 넣는 깊이(m)
const ROOT = 0.003; // 일어선 조각의 뿌리를 옷감 속으로 넣는 깊이(m)
const INSET = 0.93; // 사진에서 뗀 그림을 읽는 자리(테두리 = 1)
const FULL = 2.6; // 클수록 테두리 가까이까지 통통하다

const dot = (a, b) => a.reduce((sum, v, k) => sum + v * b[k], 0);

/** 가운데에서 t(0~1)만큼 나간 자리의 부푼 정도 */
const swell = (t) => Math.sqrt(Math.max(0, 1 - t ** FULL));

/**
 * @param list 조각마다 {
 *   at 붙은 자리. 사진에 찍힌 자리 [둘레 -1~1, 줄 0~1](surface.js의 atTurn),
 *   outline 테두리 [[x, y], …]. 붙은 자리에서 잰 사진 속 옷의 cm이고, x는 사진의 오른쪽, y는 사진의 아래쪽(밑단 쪽),
 *   thickMm 가운데의 두께, standDeg 붙은 자리에서 일어선 각도(0 = 옷 위에 얹힘, 90 = 똑바로 섬),
 *   ballCm 테두리 대신 적는 방울의 지름, stalkCm 방울이 옷에서 떨어진 길이, leanDeg 방울이 옆으로 기운 각도(+ = 오른쪽),
 *   cut 사진에서 떼어 둔 이 조각의 그림(fabric.cuts), color 그림이 없을 때 쓰는 색,
 *   fur { mm, perCm, curl } 겉에 난 털(fur.js), hard 플라스틱처럼 매끈한지,
 *   details 이 조각 위에 한 번 더 얹은 것(코, 주둥이, 와펜). { outline, thickMm, color, fur, hard }. 자리는 이 조각의 테두리와 같은 cm로 적는다 }
 * @param seat (조각, 크기 배율) => 붙을 자리. surfaceSeat 또는 plainSeat
 */
export function makePlush(body, list, seat, fabric) {
  const { scale } = fabric;
  return [list].flat().flatMap((piece) => {
    const { frame, lay } = seat(piece, scale);
    return piece.ballCm ? [ball(body, piece, frame, scale)] : cushion(body, piece, frame, lay, fabric);
  });
}

/** 몸판 위의 자리. lay(x, y, high) = 붙은 자리에서 옆으로 x, 밑단 쪽으로 y(m)인 옷감 위로 high(m) */
export const surfaceSeat = (surface) => (piece, scale) => {
  const spot = surface.seek({ atTurn: piece.at }),
    frame = surface.frame(spot, 0.006),
    reach = Math.max(...(piece.outline ?? [[0, 0]]).flat().map(Math.abs)) * scale * 0.0101 + 0.001,
    on = piece.standDeg || piece.ballCm ? null : surface.patch(spot, reach, reach);
  return { frame, lay: on && ((x, y, high) => surface.down(...on(x, y), high)) };
};

/** 모자처럼 겉면을 cm로 못 재는 곳. spot([옆 -1~1, 목솔기 0 ~ 입구 1]) => 겉면의 점, middle = 모자 안쪽의 한 점 */
export const plainSeat = (spot, middle) => (piece) => {
  const [x, t] = piece.at,
    p = spot(x, t),
    right = unit(minus(spot(x + 0.05, t), spot(x - 0.05, t))),
    down = minus(spot(x, t - 0.08), spot(x, t + 0.08)),
    up = unit(cross(down, right)),
    out = dot(up, minus(p, middle)) < 0 ? up.map((v) => -v) : up,
    aside = dot(down, right),
    frame = { p, right, tail: unit(down.map((v, k) => v - right[k] * aside)), out };
  return { frame, lay: (x, y, high) => move(frame.p, [frame.right, x], [frame.tail, y], [frame.out, high]) };
};

/** 테두리가 있는 조각과 그 위에 얹은 것들 */
function cushion(body, piece, frame, lay, fabric) {
  const { outline, thickMm = 8, standDeg = 0, details = [], cut } = piece,
    cm = fabric.scale / 100,
    rim = evenly(outline, AROUND),
    middle = centerOf(rim),
    thick = (thickMm / 1000) * Math.min(1.3, fabric.scale),
    [lo, hi] = [Math.min, Math.max].map((most) => [0, 1].map((k) => most(...outline.map((p) => p[k])))),
    /** 사진에서 떼어 둔 그림의 자리. 테두리에 배경이 묻지 않게 조금 안쪽을 읽는다. 없으면 색만 쓴다 */
    picture = (p) => {
      const near = 1 - (1 - INSET) * smooth(0.75, 1, depthIn(rim, middle, p));
      return cut && fabric.patch(cut, ...p.map((v, k) => (middle[k] + (v - middle[k]) * near - lo[k]) / (hi[k] - lo[k])));
    },
    stands = standDeg > 0,
    put = stands ? standing(frame, middle, standDeg, cm) : (x, y, high) => lay(x * cm, y * cm, high),
    root = frame.p,
    /** 앞면의 높이. 얹은 것이 이 위에 놓인다 */
    face = (p) => (thick / (stands ? 2 : 1)) * swell(depthIn(rim, middle, p)),
    lids = details.filter((one) => !one.fur).map((one) => evenly(one.outline, AROUND)),
    whole = sheet(body, piece, { bare: (p) => lids.some((lid) => depthIn(lid, centerOf(lid), p) < 1), // 위에 얹은 것이 털에 묻히지 않게 그 밑의 털은 비운다
      rim, middle, root, put, picture, rows: rowsOf(stands), high: (t, side) => side * (thick / (stands ? 2 : 1)) * swell(t) });
  return [
    whole,
    ...details.map((one) => {
      const line = evenly(one.outline, AROUND);
      return sheet(body, { color: piece.color, ...one }, {
        rim: line,
        middle: centerOf(line),
        root,
        put,
        picture: one.color ? () => null : picture,
        rows: rowsOf(false),
        high: (t, side, p) => face(p) + (side < 0 ? -SUNK : ((one.thickMm ?? 2) / 1000) * swell(t)),
      });
    }),
  ];
}

/** 앞면 가운데 → 테두리, 그다음 뒷면 가운데까지(선 조각) 또는 옷감 속까지(얹힌 조각)의 줄 [가운데에서 나간 몫, 앞 1 뒤 -1] */
const rowsOf = (both) => [
  ...FAR.map((t) => [t, 1]),
  ...(both ? FAR.slice(0, -1).toReversed().map((t) => [t, -1]) : [[1, -1]]),
];

function sheet(body, { color, fur, hard, cut }, { rim, middle, root, put, picture, rows, high, bare = () => false }) {
  const part = emptyPart(AROUND + 1, rows.length, [hard ? 2 : 3, 1], {
      stiff: root,
      flip: true,
      ...(fur && { fur: { mm: 5, curl: 0.6, ...fur }, bald: [] }),
    }),
    flat = color ? [...rgb(color), 0.5] : null,
    [s, c] = body.polar(...root),
    lying = rows.at(-1)[0] === 1;
  for (const [t, side] of rows)
    for (let j = 0; j <= AROUND; j++) {
      const p = rim[j % AROUND].map((v, k) => middle[k] + (v - middle[k]) * t),
        under = lying && side < 0,
        uv = picture(p);
      part.pos.push(...put(...p, under ? high(1, -1, p) - SUNK : high(t, side, p)));
      part.uv.push(...(uv ?? [0.5, 0.5]));
      part.tint.push(...(uv && cut !== null ? [0, 0, 0, 0] : (flat ?? [0, 0, 0, 0])));
      part.edge.push(under ? 0.6 : t > 0.93 ? 0.88 : 1, 9);
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
      part.bald?.push(under || bare(p) ? 1 : 0);
    }
  return part;
}

/**
 * 옷에서 일어선 조각의 자리. 붙은 자리에서 조각의 가운데로 가는 쪽을 겉으로 들어 올린다. 날개는 옆으로, 침은 밑단 쪽으로 저절로 정해진다.
 * @returns (x, y, 앞면 쪽으로 high) => 자리
 */
function standing({ p, right, tail, out }, middle, deg, cm) {
  const [a, b] = unit([...middle, 0]),
    [cos, sin] = [Math.cos, Math.sin].map((f) => f((deg * Math.PI) / 180)),
    along = right.map((v, k) => v * a + tail[k] * b),
    aside = right.map((v, k) => v * -b + tail[k] * a),
    way = along.map((v, k) => v * cos + out[k] * sin),
    front = along.map((v, k) => out[k] * cos - v * sin);
  return (x, y, high) => move(p, [way, (x * a + y * b) * cm - ROOT], [aside, (y * a - x * b) * cm], [front, high]);
}

/** 방울. 자루가 있으면 겉으로 떨어져 있고, 자루는 방울과 같은 조각의 가는 끝이다 */
function ball(body, { ballCm, stalkCm = 0, leanDeg = 0, color, fur, hard }, { p, right, out }, scale) {
  const r = (ballCm * scale) / 200,
    lean = (leanDeg * Math.PI) / 180,
    up = unit(out.map((v, k) => v * Math.cos(lean) + right[k] * Math.sin(lean))),
    side = unit(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1])),
    other = cross(up, side),
    stalk = (stalkCm * scale) / 100,
    far = stalk + r * (stalk ? 0.95 : 0.8),
    /** [가운데에서 밖으로, 뿌리에서 위로]. 자루의 밑에서 시작해 방울의 꼭대기로 간다 */
    line = [
      ...(stalk ? [[r * 0.22, -ROOT], [r * 0.2, stalk * 0.5]] : []),
      ...Array.from({ length: ROUND }, (_, k) => {
        const g = ((k + (stalk ? 1 : 0)) / (ROUND - 1 + (stalk ? 1 : 0))) * Math.PI;
        return [Math.sin(g) * r, far - Math.cos(g) * r];
      }),
    ],
    part = emptyPart(AROUND / 2 + 1, line.length, [hard ? 2 : 3, 1], { stiff: p, flip: true, ...(fur && { fur: { mm: 4, curl: 0.4, ...fur }, bald: [] }) }),
    [s, c] = body.polar(...p);
  for (const [wide, high] of line)
    for (let j = 0; j <= AROUND / 2; j++) {
      const g = (j / (AROUND / 2)) * 2 * Math.PI;
      part.pos.push(...move(p, [side, Math.cos(g) * wide], [other, Math.sin(g) * wide], [up, high]));
      part.uv.push(0.5, 0.5);
      part.tint.push(...rgb(color), 0.5);
      part.edge.push(high < far - r * 0.6 ? 0.78 : 1, 9);
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
      part.bald?.push(high < far - r ? 1 : 0);
    }
  return part;
}

/** 닫힌 테두리를 같은 길이로 나눈 점들. 어느 쪽으로 돌며 적었든 사진에서 시계 방향으로 맞춘다 */
function evenly(outline, count) {
  const area = outline.reduce((sum, [x, y], k) => {
      const [u, v] = outline[(k + 1) % outline.length];
      return sum + x * v - u * y;
    }, 0),
    line = rounded(rounded(dense(area < 0 ? outline.toReversed() : outline))),
    ends = [...line, line[0]],
    far = [0];
  for (let k = 1; k < ends.length; k++) far.push(far[k - 1] + Math.hypot(...minus(ends[k], ends[k - 1])));
  return Array.from({ length: count }, (_, n) => {
    const goal = (n / count) * far.at(-1),
      k = Math.max(1, far.findIndex((v) => v > goal)),
      t = (goal - far[k - 1]) / (far[k] - far[k - 1] || 1);
    return ends[k - 1].map((v, i) => v + (ends[k][i] - v) * t);
  });
}

/** 긴 변을 짧게 나눈다. 네모난 와펜의 모서리만 둥글고 변은 곧게 남는다 */
function dense(line) {
  const size = Math.max(...[0, 1].map((k) => Math.max(...line.map((p) => p[k])) - Math.min(...line.map((p) => p[k])))) || 1;
  return line.flatMap((p, k) => {
    const q = line[(k + 1) % line.length],
      n = Math.max(1, Math.round(Math.hypot(...minus(q, p)) / size / 0.18));
    return Array.from({ length: n }, (_, i) => p.map((v, a) => v + ((q[a] - v) * i) / n));
  });
}

/** 점을 듬성하게 찍은 테두리의 모난 데를 깎는다 */
const rounded = (line) =>
  line.flatMap((p, k) => {
    const q = line[(k + 1) % line.length];
    return [0.25, 0.75].map((t) => p.map((v, i) => v + (q[i] - v) * t));
  });

const centerOf = (rim) => [0, 1].map((k) => rim.reduce((sum, p) => sum + p[k], 0) / rim.length);

/** 점이 가운데 0 ~ 테두리 1 가운데 어디쯤인지. 가장 가까운 방향의 테두리 점과 견준다 */
function depthIn(rim, middle, p) {
  const [dx, dy] = minus(p, middle),
    long = Math.hypot(dx, dy);
  if (long < 1e-6) return 0;
  let [best, wide] = [-2, 1];
  for (const q of rim) {
    const [x, y] = minus(q, middle),
      l = Math.hypot(x, y) || 1,
      same = (x * dx + y * dy) / l / long;
    if (same > best) [best, wide] = [same, l];
  }
  return Math.min(1, long / wide);
}
