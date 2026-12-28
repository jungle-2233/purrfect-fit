// 벨크로로 여미는 덮개: 도톰하게 솟은 네모 천, 가장자리 테두리와 박음질, 덮개 끝으로 보이는 보들보들한 벨크로 면.
import { onCloth } from "./buckle.js";
import { clamp, COLS, mix, smooth } from "./grid.js";
import { dye, roundRect, WOVEN } from "./solid.js";
import { emptyPart, rgb } from "./trims.js";

const INSETS = [0, 0, 0.12, 0.4, 1]; // 옆면에서 윗면으로 넘어가는 줄마다 안으로 들어온 거리(두께의 몇 배)
const RISES = [0, 0.55, 0.84, 0.99, 1]; // 그 줄의 높이(두께의 몇 배)
const FLAT = [0.8, 0.6, 0.4, 0.2, 0.02]; // 윗면을 나눈 줄. 몸의 굴곡을 따라가게 촘촘히 둔다
const SEAM = 0.0035; // 가장자리에서 박음질까지(m)
const CORNERS = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b])); // 덮개가 옷 위에 다 있는지 보는 점
const PIPE = 8; // 테두리를 자른 원의 점 수

/**
 * @param list 덮개마다 {
 *   atTurn 사진에 찍힌 자리(surface.js의 seek), 또는 on "back"(기본) | "belly", atCm [옆, 목솔기에서 아래] 또는 atShare [옆 cm, 아래로 간 몫],
 *   turnDeg 덮개가 뻗는 방향. 0 = 옆(등에서 보아 오른쪽), 90 = 밑단 쪽,
 *   lengthCm 뻗는 길이, widthCm 폭, roundCm 뻗은 끝의 둥근 정도, thickMm 두께,
 *   color 없으면 몸판의 옷감, pipe { color, wideMm, fur } 가장자리 테두리,
 *   loopCm 덮개 끝 너머로 보이는 벨크로 면의 길이(없으면 0), loopColor }
 */
export function makeVelcro(body, { surface, fabric, thick, lens }, list) {
  return [list].flat().flatMap((tab) => {
    const { turnDeg = 0, lengthShare, lengthCm = lengthShare ? lengthShare * lens[COLS / 2] * 100 : 6, widthCm = 5, roundCm = 1, thickMm = 2 + thick * 500, color, pipe, loopCm = 0.7, loopColor = "#f2efe8" } = tab,
      [x0, y0] = tab.atCm ?? [tab.atShare?.[0] ?? 0, (tab.atShare?.[1] ?? tab.atTurn[1]) * lens[tab.on === "belly" ? 0 : COLS / 2] * 100],
      [long, wide, high] = [lengthCm / 100, widthCm / 100, thickMm / 1000],
      [c, s] = [Math.cos, Math.sin].map((f) => f((turnDeg * Math.PI) / 180)),
      far = long / 2 + loopCm / 100 + 0.004,
      half = wide / 2 + 0.004,
      place = (x) =>
        surface.patch(
          surface.seek(tab, (x - x0) / 100),
          Math.abs(c) * far + Math.abs(s) * half,
          Math.abs(s) * far + Math.abs(c) * half,
        ),
      sheet = clear(place, x0, (sheet) => CORNERS.every(([a, b]) => { const [u, v] = [(a * long) / 2 + a * 0.008, (b * wide) / 2 + b * 0.008]; return onCloth(surface, sheet(u * c - v * s, u * s + v * c)); })),
      base = 0.0008 + thick * 0.2,
      /** 덮개 가운데에서 뻗는 쪽으로 u, 옆으로 v(m), 겉으로 n인 점을 조각에 적는다 */
      put = (part, u, v, n, shade, tint) => {
        const [x, y] = [u * c - v * s, u * s + v * c],
          p = surface.down(...sheet(x, y), base + n),
          [bs, bc] = body.polar(...p);
        part.pos.push(...p);
        part.uv.push(...fabric.on(x0 + x * 100, y0 + y * 100));
        part.edge.push(shade, 9);
        part.tint.push(...(tint ?? [0, 0, 0, 0]));
        part.s.push(clamp(bs, 0, body.total));
        part.c.push(bc % COLS);
      },
      /** 붙인 끝은 눌려 있고 뻗은 끝은 조금 들려 있다 */
      lift = (u) => 0.0012 * smooth(0.15 * long, 0.5 * long, u),
      made = [],
      edge = tabOutline(long, wide, roundCm / 100),
      closed = [...edge, edge[0]];

    // 1. 덮개
    const inner = (d) => closed.map(([u, v]) => shrink(u, v, d, long, wide)),
      last = INSETS.at(-1) * high,
      rings = [
        ...INSETS.map((d, k) => ({ line: inner(d * high), n: RISES[k] * high, shade: [0.45, 0.8, 1, 1.03, 1][k] })),
        { line: inner(Math.max(last * 1.05, SEAM)), n: high * 0.97, shade: 0.9 },
        ...FLAT.map((t) => ({ line: inner(Math.max(last * 1.05, SEAM) + 0.002).map(([u, v]) => [u * t, v * t]), n: high * (1.02 + 0.1 * (1 - t * t)), shade: 1 })),
      ],
      flap = emptyPart(closed.length, rings.length, [0, 1], { flip: false }),
      tint = color ? [...rgb(color), 0.5] : null;
    for (const { line, n, shade } of rings) for (const [u, v] of line) put(flap, u, v, n + lift(u) * (n > 0 ? 1 : 0.6), shade, tint);
    flap.sewn = [Array.from({ length: closed.length }, (_, k) => [INSETS.length, k])];
    made.push(flap);

    // 2. 가장자리를 감싼 테두리
    if (pipe) {
      const r = (pipe.wideMm ?? 3) / 2000,
        part = emptyPart(closed.length, PIPE + 1, pipe.fur ? [0, 1] : [1, 1]),
        paint = [...rgb(pipe.color), 0.5];
      for (let i = 0; i <= PIPE; i++) {
        const g = (i / PIPE) * 2 * Math.PI;
        for (const [u, v] of closed) {
          const [pu, pv] = shrink(u, v, -Math.cos(g) * r, long, wide);
          put(part, pu, pv, high * 0.45 + lift(u) + Math.sin(g) * Math.max(r, high * 0.62), 0.85 + 0.2 * Math.sin(g), paint);
        }
      }
      part.flip = true;
      if (pipe.fur) part.fur = { mm: 3, perCm: 10, curl: 0.9, ...pipe.fur };
      made.push(part);
    }

    // 3. 덮개 끝 너머로 보이는 벨크로 면: 짧고 고불고불한 올이 서 있고 둘레가 박혀 있다
    if (loopCm > 0) {
      const [from, to] = [long / 2 - 0.012, long / 2 + loopCm / 100],
        w = wide * 0.8,
        [rows, cols] = [12, 20],
        part = emptyPart(cols + 1, rows + 1, WOVEN, { open: true, flip: true, fur: { mm: 1.1, perCm: 16, curl: 1 }, bald: [] }),
        paint = dye(loopColor);
      for (let i = 0; i <= rows; i++)
        for (let j = 0; j <= cols; j++) {
          const rim = Math.min(rows - i, j, cols - j);
          put(part, mix(from, to, i / rows), (j / cols - 0.5) * w, rim ? 0.0007 : -0.0004, rim ? 0.92 : 0.6, paint);
          part.bald.push(rim < 2 ? 1 : 0);
        }
      part.sewn = [
        [
          [0, 1.4],
          [rows - 1.4, 1.4],
          [rows - 1.4, cols - 1.4],
          [0, cols - 1.4],
        ],
      ];
      made.push(part);
    }
    return made;
  });
}

/** 앞다리 구멍을 가리면 등 쪽으로 조금씩 옮겨 본다. 작은 강아지는 구멍이 가까워서 상품에 적힌 자리에 다 못 들어간다 */
function clear(place, x0, fits) {
  const first = place(x0);
  if (fits(first)) return first;
  for (let up = 0.5; up <= Math.min(7, Math.abs(x0)); up += 0.5) {
    const sheet = place(x0 - Math.sign(x0) * up);
    if (fits(sheet)) return sheet;
  }
  return first;
}

/** 덮개의 테두리. 뻗은 끝(+u)의 모서리만 둥글다. 둘레의 점을 고르게 나눠 몸의 굴곡을 따라가게 한다 */
function tabOutline(long, wide, round) {
  const soft = roundRect(0, 0, long, wide, round),
    hard = roundRect(0, 0, long, wide, 0.002),
    list = soft.map((q, k) => (q[0] > 0 ? q : hard[k])),
    out = [];
  list.forEach((q, k) => {
    const next = list[(k + 1) % list.length],
      steps = Math.max(1, Math.round(Math.hypot(next[0] - q[0], next[1] - q[1]) / 0.004));
    for (let n = 0; n < steps; n++) out.push([mix(q[0], next[0], n / steps), mix(q[1], next[1], n / steps)]);
  });
  return out;
}

/** 테두리의 점을 가운데 쪽으로 d(m)만큼 들인다 */
const shrink = (u, v, d, long, wide) => [u * (1 - (2 * d) / long), v * (1 - (2 * d) / wide)];
