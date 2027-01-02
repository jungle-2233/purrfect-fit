// 머리에 쓴 모자. 목솔기에서 머리 뒤를 감싸고 올라와 이마와 턱 밑에서 얼굴만 내놓는다. 강아지의 귀는 모자 안에 들어간다(cover.js, hair.js).
import { clamp, COLS, mix, smooth } from "./grid.js";
import { makeEars } from "./ears.js";
import { makePlush, plainSeat } from "./plush.js";
import { minus, unit } from "./surface.js";
import { emptyPart, rgb } from "./trims.js";

const TOP = COLS / 2; // 등 가운데 칸
const ROWS = 34; // 목솔기에서 얼굴 둘레까지 나눈 줄 수
const CUTS = 24; // 머리를 자르며 둘레를 재는 단면의 수
const TURNS = 48; // 단면 하나에서 재는 방향의 수
// 원래 모형(뼈대가 모든 품종에서 같다)에서 얼굴 둘레가 지나는 자리 [x, y, z]. 이마는 눈 위와 귀 앞 사이, 턱은 목과 만나는 곳
export const BROW = [0, 0.377, 0.214];
export const CHIN = [0, 0.283, 0.194];
const UNDER_CHIN = 0.022; // 목솔기에서 턱 밑의 얼굴 둘레까지 가장 짧은 길이(m)
const EASE = 0.004; // 털을 누르고 머리에서 뜨는 높이(m)
const PUFF = 0.007; // 뒤통수에서 더 부푸는 높이(m)
const ON_HEAD = [0.04, 0.55]; // 목솔기 0 ~ 얼굴 둘레 1에서 목을 따르던 천이 머리를 따르게 되는 자리
const SEWN = 0.8; // 움직일 때 목솔기 0 ~ 얼굴 둘레 1에서 여기까지는 몸판의 목솔기에 끌려간다. 뼈만 따라가면 고개를 숙일 때 모자와 몸판 사이가 벌어져 목털이 나온다
const SEEN = [0.4, 0.78]; // 등 쪽에서 찍은 사진에 보이는 모자의 폭(정수리 0 ~ 턱 밑 1)과 높이(목솔기 0 ~ 얼굴 둘레 1). 나머지는 거울처럼 되접어 쓴다
const LOOSE = /^(ear|tail)/;

/**
 * @param hood hood.js와 같은 값. worn = 머리에 썼는지. 귀와 솜 조각의 자리는 [옆 -1~1(±1 = 턱 밑), 목솔기 0 ~ 얼굴 둘레 1]
 * @param cloth ring = 목솔기의 자리(칸마다 { s, c, r, low })
 */
export function makeWornHood(body, hood, { ring, thick, fabric, neck }) {
  const { thickMm = 3, color, rimColor, fur, ears, plush } = hood,
    S = body.scale,
    lap = thickMm / 1000 + 0.001,
    from = ring.map((q) => body.place(q.s, q.c, q.r - q.low)),
    shell = shellOf(body, from, body.place(neck + 0.01, 0, 0), body.place(neck, 0, 0), thick + EASE * S),
    lines = Array.from({ length: COLS + 1 }, (_, c) => shell(c % COLS, from[c % COLS])),
    rows = ROWS + 4,
    part = emptyPart(COLS + 1, rows, [0, 1], { flip: true, binds: [], still: true, sewnBy: (i) => 1 - smooth(0, SEWN, i / ROWS) }),
    whole = color ? [...rgb(color), 0.5] : [0, 0, 0, 0],
    tint = rimColor ? [...rgb(rimColor), 0.5] : whole,
    head = body.dog.meta.bones.findIndex((b) => b.name === "head");
  // 얼굴 둘레는 안으로 접는다
  for (const line of lines) {
    const end = line.at(-1),
      way = unit(minus(end, line.at(-3))),
      inner = unit(minus(shell.middle, end));
    for (const [f, d] of [[0.5, 0.25], [0.35, 0.8], [-1.6, 1.2]]) line.push(end.map((v, k) => v + way[k] * f * lap + inner[k] * d * lap));
  }
  /** 점이 따라가는 뼈. 목솔기에서는 몸판과 같고 올라갈수록 머리를 따른다 */
  const bindOf = (p, t, c) => {
    const { s, c: at } = ring[c],
      on = smooth(...ON_HEAD, t),
      own = body.follow(s, at, p).map((w, k) => [w * (1 - on), body.boneIds[k]]);
    own.push([on, head]);
    return [own.filter(([w]) => w > 0.001), body.read(body.B, s, at) * (1 - on)];
  };
  for (let i = 0; i < rows; i++)
    lines.forEach((line, j) => {
      const p = line[i],
        t = Math.min(1, i / ROWS),
        [s, c] = body.polar(...p),
        across = j / COLS; // 턱 밑에서 뒤통수를 지나 다시 턱 밑까지
      part.pos.push(...p);
      part.uv.push(...(fabric.patch("hood", mirrored(0.5 + (across - 0.5) / SEEN[0]), 1 - mirrored(t / SEEN[1])) ?? fabric.piece((across - 0.5) * 34 + 20, t * 22)));
      part.edge.push(j === TOP && i <= ROWS ? 0.72 : i === ROWS - 2 ? 0.82 : 1, 9); // 가운데 솔기와 입구 박음질
      part.tint.push(...(i >= ROWS - 2 ? tint : whole));
      part.s.push(clamp(s, 0, body.total));
      part.c.push(c % COLS);
      part.binds.push(bindOf(p, t, j % COLS));
    });
  if (fur) part.fur = { mm: 7, ...fur };
  part.sewn = [lines.map((_, j) => [ROWS - 2.5, j]), ...[-0.8, 0.8].map((x) => Array.from({ length: ROWS - 3 }, (_, i) => [i + 1, TOP + x]))];
  const spot = (x, t) => {
      const [i, j] = [Math.round(clamp(t, 0, 1) * ROWS), (Math.round((x * 0.5 + 0.5) * COLS) + COLS) % COLS];
      return lines[j][i];
    },
    worn = [
      ...(plush ? makePlush(body, plush, plainSeat(spot, shell.middle), fabric) : []),
      ...(ears ? makeEars(body, { color: color ?? "#e8e2d8", apart: 0.27, at: 0.66, ...ears, sizeCm: (ears.sizeCm ?? 4) * Math.min(1.3, fabric.scale) }, spot, ears.fur ?? fur) : []),
    ];
  // 모자에 단 것은 머리와 함께만 움직인다
  for (const one of worn) {
    delete one.stiff;
    Object.assign(one, { still: true, binds: Array.from({ length: one.pos.length / 3 }, () => [[[1, head]], 0]) });
  }
  return { parts: [part, ...worn], rims: [lines.slice(0, COLS).map((line) => line[ROWS + 1])] };
}

/**
 * 목솔기에서 얼굴 둘레까지 머리를 감싸는 겉면. 가운데 선을 따라 머리를 여러 번 잘라 둘레를 재고, 오목한 목덜미는 천이 건너게 한다.
 * @returns (칸, 목솔기의 점) => 줄마다의 점
 */
function shellOf(body, from, ahead, seat, ease) {
  const { pos } = body,
    { bone, wgt } = body.dog.skin,
    names = body.dog.meta.bones.map((b) => b.name),
    held = names.map((name) => /^(head|neck2)/.test(name)),
    loose = names.map((name) => LOOSE.test(name)),
    [brow, low] = [BROW, CHIN].map((p) => body.at(p)),
    n0 = unit(minus(ahead, seat)),
    // 목솔기가 턱에 가까운 강아지에서도 턱 밑에 천이 남게, 얼굴 둘레의 아래 끝을 목솔기보다 위에 둔다
    short = Math.max(0, UNDER_CHIN * body.scale - minus(low, from[0]).reduce((sum, v, k) => sum + v * n0[k], 0)),
    chin = low.map((v, k) => v + n0[k] * short),
    start = [0, 1, 2].map((k) => from.reduce((sum, p) => sum + p[k], 0) / from.length),
    end = brow.map((v, k) => (v + chin[k]) / 2),
    depth = Math.hypot(...minus(chin, end)),
    up1 = unit(minus(brow, chin)),
    n1 = unit([0, -up1[2], up1[1]]).map((v, k, all) => (all[2] < 0 ? -v : v)),
    long = Math.hypot(...minus(end, start)),
    turn = start.map((v, k) => v + n0[k] * long * 0.5), // 가운데 선이 휘는 자리
    stations = Array.from({ length: CUTS + 1 }, (_, i) => {
      const t = i / CUTS,
        n = unit(n0.map((v, k) => mix(v, n1[k], smooth(0, 1, t)))),
        c = start.map((v, k) => (1 - t) ** 2 * v + 2 * t * (1 - t) * turn[k] + t * t * end[k]);
      return { c, n, up: [0, n[2], -n[1]], far: new Float32Array(TURNS) };
    });
  // 단면마다 방향마다 가장 먼 살. 머리는 볼록하므로 옆 단면의 점도 함께 본다
  for (let v = 0; v < pos.length / 3; v++) {
    const o = v * 4,
      w = [wgt[o], wgt[o + 1], 255 - wgt[o] - wgt[o + 1]];
    let [on, off] = [0, 0];
    for (let k = 0; k < 3; k++) {
      if (held[bone[o + k]]) on += w[k];
      if (loose[bone[o + k]]) off += w[k];
    }
    if (on < 100 || off > 40) continue;
    const p = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    for (const { c, n, up, far } of stations) {
      const d = minus(p, c),
        deep = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      if (Math.abs(deep) > 0.006 * body.scale) continue;
      const [x, y] = [d[0], d[1] * up[1] + d[2] * up[2]];
      for (let g = 0; g < TURNS; g++) {
        const a = (g / TURNS) * 2 * Math.PI;
        far[g] = Math.max(far[g], x * Math.sin(a) - y * Math.cos(a)); // 0 = 턱 밑, 반 바퀴 = 정수리
      }
    }
  }
  /** 볼록한 단면에서 a 방향으로 살이 끝나는 거리 */
  const reach = (far, a) => {
    let r = 1e9;
    for (let g = 0; g < TURNS; g++) {
      const cos = Math.cos((g / TURNS) * 2 * Math.PI - a);
      if (cos > 0.2) r = Math.min(r, far[g] / cos);
    }
    return r;
  };
  const wide = Array.from({ length: COLS }, (_, c) => {
    const a = (c / COLS) * 2 * Math.PI,
      d = minus(from[c], stations[0].c),
      line = stations.map(({ far }, i) => reach(far, a) + ease + PUFF * body.scale * Math.sin((i / CUTS) * Math.PI) * smooth(-1, 0.6, -Math.cos(a)));
    line[0] = Math.hypot(...d);
    // 목이 두꺼운 강아지에서는 단면의 아래가 목까지 재어진다. 얼굴 둘레의 아래 끝은 턱보다 더 내려가지 않게 한다
    const down = Math.cos(a);
    if (down > 0.3) line[CUTS] = mix(line[CUTS], Math.min(line[CUTS], depth / down + ease), smooth(0.3, 0.8, down));
    for (let i = 1; i < line.length; i++) if (!(line[i] < 1)) line[i] = line[i - 1];
    // 오목한 자리는 줄이 팽팽하게 건넌다
    for (let n = 0; n < 200; n++) for (let i = 1; i < CUTS; i++) line[i] = Math.max(line[i], (line[i - 1] + line[i + 1]) / 2);
    return line;
  });
  // 칸 사이를 고른다. 목솔기는 몸판에 붙어 있으므로 그대로 둔다
  for (let n = 0; n < 6; n++) {
    const was = wide.map((line) => line.slice());
    for (let c = 0; c < COLS; c++) for (let i = 1; i <= CUTS; i++) wide[c][i] = mix(was[c][i], (was[(c + 1) % COLS][i] + was[(c + COLS - 1) % COLS][i]) / 2, 0.6);
  }
  const shell = (c, seam) => {
    const a = (c / COLS) * 2 * Math.PI,
      at = stations.map(({ c: middle, up }, i) => middle.map((v, k) => v + (k ? 0 : Math.sin(a) * wide[c][i]) - up[k] * Math.cos(a) * wide[c][i]));
    at[0] = seam;
    // 턱 밑은 짧고 오목해서, 단면을 따라가면 천이 뒤집힌다. 목솔기에서 턱까지 곧게 잇고 조금만 부풀린다
    const under = smooth(0.1, 0.85, Math.cos(a)),
      [last, way] = [at[CUTS], unit(minus(from[c], start))];
    if (under)
      for (let i = 1; i < CUTS; i++) {
        const t = i / CUTS,
          swell = Math.sin(t * Math.PI) * 0.003 * body.scale;
        at[i] = at[i].map((v, k) => mix(v, mix(seam[k], last[k], t) + way[k] * swell, under));
      }
    // 줄을 고르게 나눈다
    const far = [0];
    for (let i = 1; i < at.length; i++) far.push(far[i - 1] + Math.hypot(...minus(at[i], at[i - 1])));
    return Array.from({ length: ROWS + 1 }, (_, i) => {
      const goal = (i / ROWS) * far.at(-1);
      let k = 1;
      while (k < CUTS && far[k] < goal) k++;
      const u = clamp((goal - far[k - 1]) / (far[k] - far[k - 1] || 1), 0, 1);
      return at[k].map((v, j) => mix(at[k - 1][j], v, u));
    });
  };
  shell.middle = end;
  return shell;
}

/** 0~1 밖으로 나간 자리를 거울처럼 되접는다 */
function mirrored(v) {
  const at = ((v % 2) + 2) % 2;
  return at > 1 ? 2 - at : at;
}
