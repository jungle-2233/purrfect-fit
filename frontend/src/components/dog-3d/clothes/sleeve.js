// 소매: 몸판의 앞다리 구멍에서 시작해 앞다리를 감싸고 내려오는 관. 구멍의 가장자리(edge.js)와 같은 점에서 시작해서 솔기가 벌어지지 않는다.
import { AROUND, outline } from "./edge.js";
import { clamp, mix, smooth } from "./grid.js";
import { legTube, measureLeg } from "./leg-shape.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";
import { makeRelief, quiltPaths } from "./relief.js";
import { bindCuff } from "./piping.js";
import { stitchOf } from "./stitches.js";

const DOWN = 28; // 솔기에서 소매 끝까지의 줄 수
const FOLD = 2; // 소매 끝을 안으로 접는 줄 수
const SEWN = 9; // 움직일 때 몸판을 따라가는 솔기 쪽 줄 수
const TUCK = 0.005; // 몸판 밑으로 들어가는 시접(m)
const HEM = 0.0075; // 접어 박은 소매 끝의 폭(m)
const TWIN = 0.003; // 두 줄로 박을 때 줄 사이(m)
const UNDER = 0.016; // 겨드랑이 쪽에서도 소매는 솔기에서 이만큼은 내려온다(m)
const TILT = 0.4; // 겨드랑이 쪽이 더 내려온 소매 끝은 이 기울기로 바깥쪽까지 이어진다
const NEAR = 300; // 소매의 뼈를 정할 때 보는 다리 살의 점 수

/** 소매 끝이 한 칸에서 뚝 떨어지지 않게, 둘레를 두 바퀴씩 돌며 이웃보다 step 넘게 높은 곳을 내린다 */
function tilted(ends, step) {
  const n = ends.length;
  for (const way of [1, n - 1])
    for (let i = 0, e = 0; i < n * 2; i++, e = (e + way) % n) {
      const next = (e + way) % n;
      ends[next] = Math.min(ends[next], ends[e] + step);
    }
  return ends;
}

/**
 * @param cloth tube.js가 만든 겉면. arms = 앞다리 구멍(armholes.js), thick = 옷감의 두께(m)
 * @returns 다리마다 { parts: 그릴 조각들(pack.js), cuff: 소매 끝의 점들 }
 */
export function makeSleeves(body, item, size, cloth) {
  const normals = skinNormals(body.dog.skin);
  return cloth.arms.holes.map((arm) => makeSleeve(body, arm, item, size, cloth, normals));
}

function makeSleeve(body, arm, item, size, { spot, hole, arms, sAt, thick, fabric, tight }, normals) {
  const { leg } = arm,
    measured = measureLeg(body, leg.side),
    { mid, found } = measured,
    tube = legTube(measured, leg.side),
    skin = makeNearSkin(
      body.pos,
      normals,
      found.map(([v]) => v),
    ),
    S = body.scale,
    fur = 0.002 + leg.loft * 0.35 * (1 - 0.85 * tight) + thick * 0.5 - leg.half * 0.2 * tight, // 작은 옷은 다리도 조인다
    gap = fur + leg.half * (arms.widen - 1),
    // 구멍을 도는 순서(edge.js)를 다리의 방향으로 바꾼다: 구멍의 위쪽이 다리의 바깥쪽이다
    seamAt = (far) => {
      const line = outline(arm, far, { spot, hole, arms, sAt, body });
      return Array.from({ length: AROUND }, (_, e) => line[(AROUND + AROUND * 0.75 - e) % AROUND]);
    },
    seam = seamAt(0),
    tuck = seamAt(TUCK).map((q, e) => q ?? seam[e]);
  const topY = Math.max(...seam.map(({ p }) => p[1])),
    cuffY = clamp(topY - size.sleeveCm / 100, mid[0][1], mid.at(-2)[1]),
    ends = tilted(
      seam.map(({ p }) => Math.max(mid[0][1], Math.min(cuffY, p[1] - UNDER * S))),
      (TILT * Math.PI * 2 * leg.half) / AROUND,
    ); // 칸마다 소매 끝의 높이
  // 소매 끝 띠(시보리)는 몸통의 밑단 띠와 같은 옷감이고 다리에 더 붙는다
  const { cuff = 0 } = item.shape,
    from = cuff ? Math.round(DOWN * (1 - cuff)) : DOWN + FOLD + 1, // 띠가 시작되는 줄
    quilted = makeRelief(item.relief),
    long = Math.max(0.01, topY - cuffY),
    whole = { pos: [], uv: [], band: [], edge: [], binds: [] },
    weigh = weigher(body, found);
  // 1. 자리: 솔기에서 다리를 감싸는 관으로 서서히 옮겨 간다
  const rows = [tuck.map(({ p, up }) => p.map((v, k) => v - up[k] * (thick * 0.4 + 0.0006)))];
  for (let i = 0; i <= DOWN + FOLD; i++) {
    const over = Math.max(0, i - DOWN),
      t = clamp(i / DOWN, 0, 1);
    rows.push(
      seam.map(({ p, up }, e) => {
        const turn = e / AROUND,
          y = mix(p[1], ends[e], t) + over * 0.004,
          fall = p[1] - y, // 솔기에서 내려온 길이
          snug = cuff ? smooth(from - 1, from + 1, i) : 0,
          puffed = cuff ? 0.0035 * S * smooth(0.35, 0.8, t) * (1 - smooth(from - 2, from + 1, i)) : 0, // 띠 바로 위는 불룩하다
          quilt = i < from ? quilted(turn * 0.12, t * long) * smooth(0, 0.2, t) * 0.8 : 0,
          off =
            gap +
            0.004 * S * (0.4 + 0.6 * t) * (1 - 0.9 * snug) +
            puffed +
            quilt -
            over * (thick * 0.6 + 0.0008),
          on = tube(Math.min(y, mid.at(-1)[1]), turn, off),
          k = smooth(0, 0.6, t),
          rise = thick * (0.5 * smooth(0, 0.008, fall) - 0.35) * (1 - k), // 솔기에서는 골이 지고 바로 아래에서 도톰해진다
          q = [mix(p[0], on[0], k) + up[0] * rise, y, mix(p[2], on[2], k) + up[2] * rise];
        // 어깨와 겨드랑이의 살 밖으로 밀어낸다
        const v = i && !over ? skin.find(...q) : -1;
        if (v >= 0) {
          const push = Math.max(0, fur * smooth(0, 0.01, fall) - skin.off);
          for (let a = 0; a < 3; a++) q[a] += normals[v * 3 + a] * push;
        }
        return q;
      }),
    );
  }
  soften(rows, DOWN);
  tauten(rows, Math.round(DOWN * 0.3) + 1, from < DOWN ? from - 2 : DOWN + 1);
  // 2. 무늬와 뼈
  const lengths = around(rows[DOWN + 1]);
  rows.forEach((row, n) => {
    const i = n - 1,
      binds = row.map((p, e) => weigh(p, seam[e], clamp(i / DOWN, 0, 1)));
    ringWise(binds, smooth(0.35, 0.9, i / DOWN));
    for (let c = 0; c <= AROUND; c++) {
      const e = c % AROUND;
      whole.pos.push(...row[e]);
      whole.edge.push(i < 0 ? 0.6 : mix(0.72, 1, smooth(0, 0.006, seam[e].p[1] - row[e][1])), 9);
      whole.binds.push(binds[e]);
      // 무늬는 소매 끝에서 잰 높이로 읽어서 가로줄이 소매 끝과 나란히 다리를 두른다. 사진에서 떼어 둔 소매가 있으면 그것을 쓴다
      const uv =
        fabric.cut("sleeve", c / AROUND, clamp(i / DOWN, 0, 1)) ??
        fabric.piece(
          lengths[(c + AROUND / 2) % (AROUND + 1)] * 100,
          (row[e][1] - ends[e]) * 100 + 2,
        );
      whole.uv.push(...uv);
      whole.band.push(uv[0], fabric.hasBand ? 1 - fabric.band((i - from) / (DOWN + FOLD + 1 - from)) : uv[1]);
    }
  });
  /** 줄 a부터 b까지를 조각 하나로 자른다. 맨 앞은 시접(-1)이다 */
  const slice = (a, b, how, uv = whole.uv, more = {}) => {
    const cut = (list, n) => list.slice((a + 1) * (AROUND + 1) * n, (b + 2) * (AROUND + 1) * n);
    return {
      pos: cut(whole.pos, 3),
      uv: cut(uv, 2),
      edge: cut(whole.edge, 2),
      binds: cut(whole.binds, 1),
      cols: AROUND + 1,
      rows: b - a + 1,
      flip: leg.side > 0,
      how,
      net: true,
      limb: leg.side,
      ...more,
    };
  };
  const last = DOWN + FOLD,
    look = stitchOf(item.material),
    /** 줄 row에서 far(m)만큼 내려온 자리를 한 바퀴 도는 박음질 */
    ring = (row, far) =>
      Array.from({ length: AROUND + 1 }, (_, c) => [
        row + 1 + (far * DOWN) / Math.max(0.01, seam[c % AROUND].p[1] - ends[c % AROUND]),
        c,
      ]),
    twin = (row, far) => Array.from({ length: look?.lines ?? 0 }, (_, k) => ring(row, far - k * TWIN)),
    panel0 = {
      seam: SEWN,
      sewn: look
        ? [
            ring(0, 0.0025),
            ...(cuff ? [ring(from, -0.002)] : twin(DOWN, -HEM)),
            ...quiltPaths(item.relief, {
              rows: Math.min(from, DOWN) + 2,
              cols: AROUND + 1,
              at: (i, c) => [(c / AROUND) * 0.12, clamp((i - 1) / DOWN, 0, 1) * long],
              keep: (row) => row > DOWN * 0.2 && row < Math.min(from, DOWN) - 1,
            }),
          ]
        : [],
    },
    parts = cuff
      ? [
          slice(-1, from, [0, 0], whole.uv, panel0),
          slice(from, last, [item.material.trim ? 1 : 0, 0], whole.band),
        ]
      : [slice(-1, last, [0, 0], whole.uv, panel0)];
  const style = item.shape.bind?.cuff;
  if (style) parts.push(bindCuff(rows, whole.binds, DOWN + 1, style, S));
  return { parts, cuff: rows[DOWN + 1] };
}

/** 한 바퀴를 도는 점들의 처음부터 잰 길이. 마지막은 한 바퀴의 길이 */
export function around(row) {
  const out = [0];
  for (let e = 1; e <= row.length; e++) {
    const [a, b] = [row[e - 1], row[e % row.length]];
    out.push(out[e - 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  return out;
}

/** 이웃과 고르게 편다. 시접과 솔기, 소매 끝은 그대로 둔다 */
export function soften(rows, down) {
  for (let n = 0; n < 3; n++) {
    const old = rows.map((row) => row.map((p) => [...p]));
    for (let i = 2; i <= down; i++)
      for (let e = 0; e < AROUND; e++)
        for (const k of [0, 2])
          rows[i][e][k] =
            (old[i][e][k] * 2 +
              old[i - 1][e][k] +
              old[i + 1][e][k] +
              old[i][(e + 1) % AROUND][k] +
              old[i][(e + AROUND - 1) % AROUND][k]) /
            6;
  }
}

/** 천은 다리의 오목한 곳을 따라 들어가지 않고 곧게 건너간다. 줄 a와 b 사이를 가운데에서 밖으로 편다 */
export function tauten(rows, a, b) {
  const mids = rows.map((row) => [0, 2].map((k) => row.reduce((sum, p) => sum + p[k], 0) / AROUND)),
    far = rows.map((row, i) => row.map((p) => Math.hypot(p[0] - mids[i][0], p[2] - mids[i][1]))),
    was = far.map((row) => [...row]);
  for (let n = 0; n < (b - a) * 3; n++)
    for (let i = a + 1; i < b; i++)
      for (let e = 0; e < AROUND; e++) far[i][e] = Math.max(far[i][e], (far[i - 1][e] + far[i + 1][e]) / 2);
  for (let i = a + 1; i < b; i++)
    rows[i].forEach((p, e) => {
      const more = far[i][e] / (was[i][e] || 1);
      for (const k of [0, 2]) p[k] = mids[i][k >> 1] + (p[k] - mids[i][k >> 1]) * more;
    });
}

/** (자리, 솔기의 자리, 솔기 0 ~ 소매 끝 1) => [뼈마다의 무게, 숨 쉴 때 부푸는 정도]. 솔기에서는 몸판과 같고, 내려갈수록 가까운 다리 살을 따른다 */
export function weigher(body, found) {
  const { skin } = body.dog,
    S = body.scale,
    every = Math.ceil(found.length / NEAR), // 살의 점을 고르게 추린다
    near = found.filter((_, i) => i % every === 0),
    away = new Float64Array(near.length);
  return (p, { s, c, p: seam }, t) => {
    const total = new Map(),
      add = (id, w) => w && total.set(id, (total.get(id) ?? 0) + w),
      share = smooth(0, 0.45, t),
      panel = body.follow(s, c, seam),
      sum = panel.reduce((a, b) => a + b, 0) || 1;
    panel.forEach((w, k) => add(body.boneIds[k], (w / sum) * (1 - share)));
    let least = 9;
    near.forEach(([, x, y, z], k) => {
      away[k] = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
      least = Math.min(least, away[k]);
    });
    // 가장 가까운 살에서부터 재서, 털이 길어 소매가 멀리 떠 있어도 빈 값이 없다
    const weigh = (d) => (d - least > 0.0008 * S ? 0 : Math.exp((least - d) / (0.00012 * S)));
    let all = 0,
      breath = body.read(body.B, s, c) * (1 - share);
    for (const d of away) all += weigh(d);
    if (share)
      near.forEach(([i], k) => {
        const part = (weigh(away[k]) / all) * share;
        if (part < 1e-4) return;
        const v = i * 4,
          [a, b] = [skin.wgt[v] / 255, skin.wgt[v + 1] / 255];
        breath += (part * skin.wgt[v + 2]) / 255;
        add(skin.bone[v], part * a);
        add(skin.bone[v + 1], part * b);
        add(skin.bone[v + 2], part * Math.max(0, 1 - a - b));
      });
    return [[...total].map(([id, w]) => [w, id]), breath];
  };
}

/** 소매 끝으로 갈수록 한 바퀴의 뼈 무게를 같게 한다. 걸을 때 소매 끝이 비스듬히 벌어지지 않는다 */
export function ringWise(binds, share) {
  if (share <= 0) return;
  const mean = new Map();
  for (const [list] of binds)
    for (const [w, id] of list) mean.set(id, (mean.get(id) ?? 0) + w / binds.length);
  for (const bind of binds) {
    const own = new Map(bind[0].map(([w, id]) => [id, w * (1 - share)]));
    for (const [id, w] of mean) own.set(id, (own.get(id) ?? 0) + w * share);
    bind[0] = [...own].map(([id, w]) => [w, id]);
  }
}
