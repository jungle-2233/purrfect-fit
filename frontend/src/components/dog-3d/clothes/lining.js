// 옷 끝으로 보이는 털 안감: 목, 앞다리 구멍, 밑단에서 겉으로 넘어온 털 띠와, 솔기를 따라 드러난 털 줄.
import { AROUND, outline } from "./edge.js";
import { clamp, COLS, mix } from "./grid.js";
import { cross, minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const HIGH = 0.0026; // 겉으로 넘어온 털 띠의 바탕이 옷감에서 뜬 높이(m)
const PILE = { mm: 6, perCm: 9, curl: 0.75 }; // 양털의 보통 길이, 1cm에 난 올 수, 곱슬한 정도
const INSIDE = 0.9; // 안쪽으로 들어가 보이는 털의 폭(cm)

/** 자른 면의 점마다 [끝에서 옷감 쪽으로 간 거리(m), 겉으로 뜬 높이(m), 그늘, 털이 눌린 정도] */
function profile(wide, inside, thick) {
  const low = -thick - 0.0012,
    out = [];
  if (wide > 0) {
    const steps = Math.max(4, Math.round(wide / 0.0035));
    out.push([wide, -0.0006, 0.6, 1], [wide * 0.985, HIGH * 0.6, 0.85, 0.35]);
    for (let k = 1; k < steps; k++) out.push([wide * (1 - k / steps), HIGH, 1, 0]);
    out.push([0.0004, HIGH * 0.8, 1, 0]);
  }
  // 겉으로 안 넘어온 안감은 테두리 밑에서 조금 삐져나온다
  if (wide > 0) out.push([-0.0014, HIGH * 0.2, 1, 0], [-0.002, (low + HIGH) * 0.4, 1, 0], [-0.0012, low * 0.8, 0.95, 0]);
  else out.push([0.001, -0.0004, 0.6, 1], [-0.003, -0.0002, 0.95, 0.9], [-0.0046, low * 0.5, 1, 0], [-0.003, low, 1, 0]);
  for (let k = 0; k <= 4; k++) out.push([0.001 + (inside * k) / 4, low, mix(0.9, 0.6, k / 4), k * 0.2]); // 깊은 곳의 털은 짧다. 길면 말린 밑단을 뚫고 나온다
  return out;
}

/**
 * 가장자리 하나를 도는 털 띠
 * @param loops 가장자리에서 옷감 쪽으로 들어가는 줄들. loops[n][k] = { p, s, c, none 천이 이어져 띠가 없는 자리인지 }
 */
function band(loops, { wideCm = 0, insideCm = INSIDE, color, thick, ...pile }) {
  const n = loops[0].length,
    rows = profile(wideCm / 100, insideCm / 100, thick),
    part = emptyPart(n + 1, rows.length, [0, 1], { fur: { ...PILE, ...pile }, bald: [] }),
    tint = [...rgb(color), 0.5],
    middle = [0, 1, 2].map((a) => loops[0].reduce((sum, { p }) => sum + p[a] / n, 0)),
    // 칸마다 가장자리에서 잰 길이
    longs = loops[0].map((_, k) => {
      const list = [0];
      for (let m = 1; m < loops.length; m++) list.push(list[m - 1] + Math.hypot(...minus(loops[m][k].p, loops[m - 1][k].p)));
      return list;
    }),
    /** 칸 k의 가장자리에서 far(m) 들어온 자리와 그곳에서 옷감 쪽을 보는 방향 */
    at = (k, far) => {
      const list = longs[k];
      let m = 1;
      while (m < list.length - 1 && list[m] < far) m++;
      const [a, b] = [loops[m - 1][k], loops[m][k]],
        t = (far - list[m - 1]) / (list[m] - list[m - 1] || 1);
      return { p: a.p.map((v, i) => mix(v, b.p[i], far > list.at(-1) ? 1 : t)), way: unit(minus(b.p, a.p)), up: loops[0][k].up && unit(loops[0][k].up) };
    };
  let turn = 0;
  for (const [far, high, shade, bald] of rows) {
    const line = loops[0].map((_, k) => at(k, Math.max(0, far))),
      ways = even(line.map(({ way }) => way)),
      aheads = line.map((_, k) => unit(minus(line[(k + 1) % n].p, line[(k + n - 1) % n].p))),
      raw = aheads.map((ahead, k) => unit(cross(ahead, ways[k]))),
      // 고리를 도는 방향과 옷감 쪽 방향의 순서는 어디서나 같으므로 겉이 어느 쪽인지는 고리 전체에서 한 번만 정한다
      sign = Math.sign(raw.reduce((sum, v, k) => sum + dot(v, unit(line[k].up ?? minus(line[k].p, middle))), 0)),
      ups = even(raw.map((v) => v.map((x) => x * sign)));
    turn ||= sign;
    for (let k = 0; k <= n; k++) {
      const { s, c, none } = loops[0][k % n],
        { p } = line[k % n],
        [way, up] = [ways, ups].map((list) => list[k % n]);
      part.pos.push(...p.map((v, a) => v + way[a] * Math.min(0, far) + up[a] * (none ? -0.004 : high)));
      part.uv.push(0, 0);
      part.edge.push(shade, 9);
      part.tint.push(...tint);
      part.bald.push(none ? 1 : bald);
      part.s.push(s);
      part.c.push(c);
    }
  }
  part.flip = turn < 0;
  return part;
}
/** 고리를 도는 방향들을 이웃과 고르게 한다. 주름진 밑단에서도 털이 갈라지지 않는다 */
function even(list) {
  const n = list.length;
  for (let turn = 0; turn < 3; turn++)
    list = list.map((v, k) => unit(v.map((x, a) => x * 2 + list[(k + 1) % n][a] + list[(k + n - 1) % n][a])));
  return list;
}


/**
 * @param edges { neck, hem } = 가장자리에서 옷감 쪽으로 들어가는 줄들, cloth = tube.js가 만든 겉면
 * @param lining { color, mm, perCm, curl, neckCm·armCm·hemCm 겉으로 넘어온 폭(0이면 안쪽 털만 보이고, 안 적으면 없다), insideCm }
 */
export function lineEdges(body, { neck, hem }, cloth, lining) {
  const { neckCm, armCm, hemCm, ...style } = lining,
    look = { ...style, lines: undefined, thick: cloth.thick },
    made = [];
  if (neckCm != null) made.push(band(neck, { ...look, wideCm: neckCm }));
  if (hemCm != null) made.push(band(hem, { ...look, wideCm: hemCm }));
  if (armCm != null && !cloth.sleeved)
    for (const arm of cloth.arms.holes) {
      const steps = Math.max(2, Math.ceil(Math.max(armCm, 0.6) / 0.25)),
        rings = Array.from({ length: steps + 1 }, (_, k) => outline(arm, (k * 0.25) / 100, { ...cloth, body })),
        edge = rings[0];
      if (edge.some((q) => !q)) continue;
      const middle = [0, 1, 2].map((a) => edge.reduce((sum, { p }) => sum + p[a] / AROUND, 0));
      // 잴 천이 없는 배 가운데 쪽은 앞 줄에서 구멍의 바깥으로 조금만 더 간다
      for (let m = 1; m < rings.length; m++)
        rings[m] = rings[m].map((q, k) => {
          if (q) return { ...q, up: edge[k].up };
          const before = rings[m - 1][k],
            { p, up } = edge[k],
            away = minus(p, middle),
            lean = dot(away, up),
            way = unit(away.map((v, a) => v - up[a] * lean));
          return { ...before, p: before.p.map((v, a) => v + way[a] * 0.0004) };
        });
      made.push(band(rings, { ...look, wideCm: armCm }));
    }
  return made;
}

/**
 * 솔기나 앞여밈을 따라 드러난 털 줄
 * @param lines { on "back" | "belly", from·to [옆 cm, 아래로 간 몫 0~1], wideCm }
 */
export function lineSeams(body, { surface, lens }, { lines = [], color, ...lining }) {
  const pile = Object.fromEntries(Object.entries(lining).filter(([name]) => name in PILE)); // 폭은 빼고 털의 모양만
  return lines.map(({ on = "back", from, to, wideCm = 0.8, ...own }) => {
    const under = on === "belly",
      long = lens[under ? 0 : COLS / 2],
      spotAt = (t) => {
        const [x, y] = [mix(from[0], to[0], t) / 100, mix(from[1], to[1], t) * long];
        return under ? surface.below(x, y) : surface.point(x, y);
      },
      far = Math.hypot((to[0] - from[0]) / 100, (to[1] - from[1]) * long),
      rows = Math.max(4, Math.round(far / 0.004)),
      cols = 8,
      wide = wideCm / 100,
      line = Array.from({ length: rows + 1 }, (_, i) => surface.down(...spotAt(i / rows))),
      part = emptyPart(cols + 1, rows + 1, [0, 1], { open: true, flip: true, fur: { ...PILE, mm: 4, ...pile, ...own }, bald: [] }),
      tint = [...rgb(own.color ?? color), 0.5];
    for (let i = 0; i <= rows; i++) {
      const { out } = surface.frame(spotAt(i / rows)),
        ahead = minus(line[Math.min(rows, i + 1)], line[Math.max(0, i - 1)]),
        side = unit(cross(out, ahead)),
        // 옷 겉면을 따라 옆으로 벌린다
        cell = surface.patch(spotAt(i / rows), wide, wide),
        { right, tail } = surface.frame(spotAt(i / rows));
      for (let j = 0; j <= cols; j++) {
        const u = (j / cols) * 2 - 1,
          x = (-u * wide) / 2,
          p = surface.down(...cell(x * dot(side, right), x * dot(side, tail)), Math.abs(u) > 0.99 ? -0.0003 : 0.0004 + 0.0024 * Math.sqrt(1 - u * u)),
          [s, c] = body.polar(...p);
        part.pos.push(...p);
        part.uv.push(0, 0);
        part.edge.push(Math.abs(u) > 0.99 ? 0.6 : 1, 9);
        part.tint.push(...tint);
        part.bald.push(Math.abs(u) > 0.99 || i === 0 || i === rows ? 0.6 : 0);
        part.s.push(clamp(s, 0, body.total));
        part.c.push(c % COLS);
      }
    }
    return part;
  });
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
