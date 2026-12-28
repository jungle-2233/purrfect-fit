// 목 끝이나 밑단을 감싸는 다른 색 테두리(바이어스, 고무줄). 옷감의 끝을 말아 감싸서 도톰하게 올라온다.
import { cross, minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const WIDE = 0.007; // 테두리의 폭(m)
const HIGH = 0.0016; // 옷감 위로 올라오는 높이(m)
// 테두리를 자른 면: [끝에서 바깥(+)이나 옷감 쪽(-)으로 간 거리(폭의 몇 배), 겉으로 뜬 높이(HIGH의 몇 배), 그늘]
const PROFILE = [
  [-1, -0.4, 0.6],
  [-0.97, 0.7, 0.85],
  [-0.8, 1.15, 1],
  [-0.45, 1.35, 1.03],
  [-0.1, 1.2, 1.03],
  [0.16, 0.5, 1],
  [0.2, -0.6, 0.9],
  [0, -1.7, 0.7],
  [-0.6, -2, 0.55],
];

/**
 * @param line 가장자리를 한 바퀴 도는 자리들 { edge 끝의 점, back 옷감 쪽으로 조금 들어온 점, s, c 뼈를 읽을 몸의 자리, none 바짓단처럼 천이 이어져 테두리가 없는 자리인지, bind 따라갈 뼈(소매와 바지. 있으면 s, c 대신 쓴다) }
 * @param color 테두리 색(#rrggbb), wideCm 폭, knit 골지처럼 짠 테두리인지, fur 털이 난 테두리(fur.js의 mm, perCm, curl)
 */
export function bindEdge(line, { color, wideCm = WIDE * 100, knit = false, fur }, scale) {
  const n = line.length,
    wide = (wideCm / 100) * Math.sqrt(scale),
    tint = [...rgb(color), 0.5],
    middle = [0, 1, 2].map((a) => line.reduce((sum, { edge }) => sum + edge[a] / n, 0)),
    part = emptyPart(n + 1, PROFILE.length, [knit ? 1 : 0, 1]),
    out = line.map(({ edge, back }, k) => {
      const ahead = unit(minus(line[(k + 1) % n].edge, line[(k + n - 1) % n].edge)),
        along = unit(minus(edge, back)), // 옷감에서 끝을 보는 방향
        up = unit(cross(ahead, along)),
        way = up.reduce((sum, v, a) => sum + v * (edge[a] - middle[a]), 0) < 0 ? -1 : 1;
      return { along, up: up.map((v) => v * way) };
    });
  let far = 0;
  const lengths = [0];
  for (let k = 1; k <= n; k++) lengths.push((far += Math.hypot(...minus(line[k % n].edge, line[k - 1].edge))));
  for (const [aside, high, shade] of PROFILE)
    for (let k = 0; k <= n; k++) {
      const { edge, s, c, none, bind } = line[k % n],
        { along, up } = out[k % n],
        [w, h] = none ? [0, -HIGH] : [aside * wide, high * HIGH];
      part.pos.push(...edge.map((v, a) => v + along[a] * w + up[a] * h));
      part.uv.push(lengths[k] * 3, aside * 0.1);
      part.edge.push(shade, 9);
      part.tint.push(...tint);
      if (bind) (part.binds ??= []).push(bind);
      part.s.push(s ?? 0);
      part.c.push(c ?? 0);
    }
  if (fur) part.fur = { mm: 6, ...fur };
  // 겉이 밖을 보게 삼각형의 방향을 맞춘다
  const { along, up } = out[0],
    turn = cross(unit(minus(line[1].edge, line[0].edge)), along);
  part.flip = turn.reduce((sum, v, a) => sum + v * up[a], 0) > 0;
  return part;
}

/** 소매 끝이나 바짓단을 감싸는 테두리. rows = 다리를 도는 줄들, binds = 점마다 따라갈 뼈, end = 끝 줄 */
export function bindCuff(rows, binds, end, style, scale) {
  const around = rows[end].length;
  return bindEdge(
    rows[end].map((edge, e) => ({ edge, back: rows[end - 4][e], bind: binds[end * (around + 1) + e] })),
    style,
    scale,
  );
}
