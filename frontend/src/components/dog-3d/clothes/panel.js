// 하네스에 달린 넓은 받침: 가슴 받침, 등판, 넓은 띠. 사진에서 딴 테두리대로 자른 도톰한 천을 몸 가운데에서 양옆으로 펴서 얹는다.
import { clamp, mix, smooth } from "./grid.js";
import { minus, unit } from "./surface.js";
import { emptyPart, move } from "./trims.js";

const CELL = 0.004; // 천을 나눈 칸의 크기(m)
const LEG = 0.003; // 가운데보다 이만큼(m) 내려온 곳부터 앞다리로 본다
const TIMES = 60; // 고르게 펴는 횟수
const ROUND = 0.0035; // 가장자리의 둥근 폭(m)

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * @param line 받침의 가운데가 놓이는 길(harness-lines.js). 몸의 한가운데를 지나야 한다
 * @param panel { outline 오른쪽 절반의 테두리 [[옆, 아래], …], 위 가운데 [0, 0]에서 시작해 아래 가운데 [0, 1]에서 끝난다. 세로 길이가 1이다,
 *   rect 무늬 그림에서 받침이 있는 자리 [왼쪽, 위, 폭, 높이](0~1). 가로는 가장 넓은 곳에 맞춘다, thickMm 두께, weave true면 옷감의 결을 입힌다 }
 * @param from 위 가운데가 놓이는 길의 자리(m), way 길을 따라 가는 쪽(±1), tallM 세로 길이, wideM 옆을 잴 때 1의 길이, under 앞다리 사이를 지나는 받침인지
 * @returns { part, rims 테두리의 점들, spot([옆, 아래]) => 받침 위의 자리 }
 */
export function makePanel(body, skin, line, follow, { outline, rect, thickMm = 3, weave, color }, { from, way, tallM, wideM, under = true }) {
  const cell = CELL * Math.max(1, body.scale),
    wide = Math.max(...outline.map(([x]) => x)),
    top = Math.min(...outline.map(([, y]) => y)),
    low = Math.max(...outline.map(([, y]) => y)),
    H = Math.ceil((wide * wideM) / cell),
    rows = Math.ceil(((low - top) * tallM) / cell) + 1,
    cols = H * 2 + 1,
    thick = thickMm / 1000,
    whole = [...outline, ...outline.toReversed().map(([x, y]) => [-x, y])].map(([x, y]) => [x * wideM, y * tallM]),
    lines = Array.from({ length: rows }, (_, i) => from + way * mix(top, low, i / (rows - 1)) * tallM),
    /** 가운데에서 오른쪽(+x)으로 far만큼씩 걸어간 점들 */
    walk = (u, far) => {
      const { p: middle, across } = line.frame(u),
        list = [middle];
      let dir = across.map((v) => v * (Math.sign(across[0]) || 1));
      for (let j = 1; j <= H; j++) {
        const p = list[j - 1],
          out = unit(minus(skin.on(p, 0.01), skin.on(p))),
          q = skin.on(move(p, [unit(dir.map((v, k) => v - out[k] * dot(dir, out))), far]));
        dir = unit(minus(q, p));
        list.push(skin.on(move(p, [dir, far]))); // 걸음의 길이는 몸이 굽어도 같다
      }
      return list;
    },
    step = (wide * wideM) / H,
    chest = Math.max(...body.legs.map(({ z, half }) => z + half)), // 앞다리보다 앞은 가슴이다
    // 앞다리 사이에서는 받침이 다리 안쪽에 닿을 만큼 오므라든다
    squeeze = even(
      lines.map((u, i) => {
        const list = walk(u, step),
          y = mix(top, low, i / (rows - 1)),
          half = widthAt(outline, y) * wideM,
          leg = !under || list[0][2] > chest ? -1 : list.findIndex((p) => p[1] < list[0][1] - LEG * body.scale);
        return leg < 0 || !half ? 1 : Math.min(1, Math.max(0.35, (leg * step) / half));
      }),
    ),
    walks = stretch(skin, lines.map((u, i) => walk(u, step * squeeze[i]))),
    /** [옆, 아래](m) 자리의 겉 */
    read = (x, y, up = 0) => {
      const i = clamp((y / tallM - top) / (low - top), 0, 1) * (rows - 1),
        j = clamp(Math.abs(x) / (wide * wideM), 0, 1) * H,
        [i0, j0] = [Math.min(rows - 2, i | 0), Math.min(H - 1, j | 0)],
        [a, b] = [i - i0, j - j0],
        p = [0, 1, 2].map((k) =>
          mix(mix(walks[i0][j0][k], walks[i0][j0 + 1][k], b), mix(walks[i0 + 1][j0][k], walks[i0 + 1][j0 + 1][k], b), a),
        );
      if (x < 0) p[0] *= -1;
      return up ? skin.above(p, up) : p;
    },
    part = emptyPart(cols, rows, [weave ? 0 : 3, 0], { open: true, net: true, sewn: [] }),
    [left, high, across, tall] = rect ?? [0, 0, 1, 1];
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const x = (j / H - 1) * wide * wideM,
        y = mix(top, low, i / (rows - 1)) * tallM,
        inside = distance(whole, x, y);
      part.pos.push(...read(x, y, mix(0.0004, thick, Math.sqrt(smooth(0, ROUND, inside)))));
      part.uv.push(left + (across * j) / (cols - 1), 1 - high - (tall * i) / (rows - 1));
      part.edge.push(1, inside);
      part.tint.push(...(color ? [...[1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16) / 255), 0.5] : [0, 0, 0, 0]));
      follow(part, part.pos.slice(-3));
    }
  // 겉이 몸 밖을 보게 한다
  const mid = Math.floor(rows / 2) * cols + H,
    at = (v) => part.pos.slice(v * 3, v * 3 + 3),
    [a, b, c] = [at(mid), at(mid + 1), at(mid + cols)],
    [u, v] = [minus(b, a), minus(c, a)],
    face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  part.flip = dot(face, minus(skin.on(a, 0.01), skin.on(a))) > 0;
  const rims = whole.flatMap((p, k) => {
    const q = whole[(k + 1) % whole.length],
      n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.006));
    return Array.from({ length: n }, (_, t) => read(mix(p[0], q[0], t / n), mix(p[1], q[1], t / n), 0.001)).flat();
  });
  return { part, rims, spot: ([x, y], up = 0) => read(x * wideM, y * tallM, up) };
}

/** 테두리의 y 자리에서 가운데부터 끝까지의 폭 */
function widthAt(outline, y) {
  let far = 0;
  for (let k = 1; k < outline.length; k++) {
    const [a, b] = [outline[k - 1], outline[k]];
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) far = Math.max(far, mix(a[0], b[0], (y - a[1]) / (b[1] - a[1])));
  }
  return far;
}

/** 줄마다의 값이 갑자기 바뀌지 않게 한다. 둘레의 가장 작은 값을 넘지 않는다 */
function even(list) {
  const least = list.map((_, i) => Math.min(...list.slice(Math.max(0, i - 2), i + 3)));
  return least.map((_, i) => {
    const near = least.slice(Math.max(0, i - 3), i + 4);
    return near.reduce((sum, v) => sum + v, 0) / near.length;
  });
}

/** 도톰한 받침은 몸의 오목한 곳을 건너간다. 둘레의 점과 고르게 펴고, 몸 속으로 들어간 점만 겉으로 내보낸다 */
function stretch(skin, rows) {
  let now = rows;
  const last = [rows.length - 1, rows[0].length - 1];
  for (let n = 0; n < TIMES; n++)
    now = now.map((row, i) =>
      row.map((p, j) => {
        const at = (a, b) => now[clamp(a, 0, last[0])][clamp(b, 0, last[1])],
          left = j ? at(i, j - 1) : [-at(i, 1)[0], ...at(i, 1).slice(1)],
          right = j < last[1] ? at(i, j + 1) : p.map((v, k) => v * 2 - left[k]),
          up = i ? at(i - 1, j) : p.map((v, k) => v * 2 - at(i + 1, j)[k]),
          down = i < last[0] ? at(i + 1, j) : p.map((v, k) => v * 2 - at(i - 1, j)[k]),
          q = p.map((_, k) => (left[k] + right[k] + up[k] + down[k]) / 4);
        return skin.above(q);
      }),
    );
  return now;
}

/** 점에서 테두리까지의 거리. 안쪽이 + */
function distance(line, x, y) {
  let [best, inside] = [1, false];
  for (let k = 0; k < line.length; k++) {
    const [ax, ay] = line[k],
      [bx, by] = line[(k + 1) % line.length],
      [dx, dy] = [bx - ax, by - ay],
      t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside;
  }
  return inside ? best : -best;
}
