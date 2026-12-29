// 올인원의 뒷다리: 몸판의 밑단에서 이어져 뒷다리를 감싸고 내려오는 관 두 개.
// 두 다리 사이는 꼬리 밑에서 배까지 트여 있다. 관의 위쪽은 몸판의 밑단과 같은 점에서 시작해서 솔기가 벌어지지 않는다.
import { COLS, clamp, mix, smooth } from "./grid.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";
import { legTube, measureLeg } from "./leg-shape.js";
import { around, ringWise, soften, tauten, weigher } from "./sleeve.js";
import { bindCuff } from "./piping.js";
import { stitchOf } from "./stitches.js";
import { unit } from "./surface.js";

const AROUND = 72; // 다리를 도는 칸 수. 방향 0 = 바깥쪽, 0.25 = 앞쪽, 0.5 = 안쪽, 0.75 = 뒤쪽
const DOWN = 34; // 솔기에서 바지 끝까지의 줄 수
const LAP = 4; // 바지의 위쪽 끝이 몸판 밑단 밑으로 들어가는 줄 수. 딱 맞대면 밑단이 물결칠 때 솔기 틈으로 털과 살이 비친다
const FOLD = 2; // 끝을 안으로 접는 줄 수
const TOP = COLS / 2; // 등 가운데 칸
const TAIL = 5; // 꼬리 양옆으로 비워 두는 칸 수
const GROIN = 0.8; // 배 쪽에서 바지가 시작되는 자리. 등 가운데 0 ~ 배 가운데 1
const FROM = 0.7; // 꼬리 옆이 관에서 놓이는 방향
const TO = 0.36; // 배 쪽 끝이 놓이는 방향
const USUAL = 0.36; // 상품에 적혀 있지 않을 때 옆 솔기에서 바지 끝까지의 길이. 등 길이의 몇 배
// 강아지 파일의 원래 자리에서 두 다리 사이로 트인 가장자리가 지나는 길 [가운데에서 옆으로, 높이, 앞뒤]. 배에서 꼬리로
const SLIT = [
  [0.012, 0.174, -0.075],
  [0.009, 0.167, -0.1],
  [0.009, 0.167, -0.128],
  [0.011, 0.174, -0.155],
  [0.016, 0.196, -0.18],
  [0.021, 0.224, -0.188],
  [0.021, 0.25, -0.18],
];

/** 몸판 밑단의 칸 c에 바지가 이어져 있는지. 이어진 곳은 열린 가장자리가 아니다 */
export const joined = (c) => {
  const off = Math.abs(c - TOP);
  return off >= TAIL && off <= TOP * GROIN;
};

/**
 * @param legs 상품에 적힌 바지 { share 옆 솔기에서 끝까지의 길이(등 길이의 몇 배), aroundShare 바지통 둘레(가슴둘레의 몇 배), cuff 끝 띠(바지 길이의 몇 배) }
 * @param cloth tube.js가 만든 겉면
 * @returns 다리마다 { parts: 그릴 조각들(pack.js), rims: 열린 가장자리의 점들 }
 */
export function makeLegs(body, item, size, cloth, legs) {
  const normals = skinNormals(body.dog.skin);
  return [1, -1].map((side) => makeLeg(body, side, item, size, cloth, legs, normals));
}

function makeLeg(body, side, item, size, { rows: ROWS, spot, thick, fabric, tight }, legs, normals) {
  const S = body.scale,
    { skin, meta } = body.dog,
    name = side > 0 ? "L" : "R",
    mine = new Set(["thigh", "shin", "hmeta"].map((k) => meta.bones.findIndex((b) => b.name === k + name))),
    owns = (v) => {
      const o = v * 4,
        w = [skin.wgt[o], skin.wgt[o + 1], 255 - skin.wgt[o] - skin.wgt[o + 1]];
      return w.reduce((sum, x, k) => sum + (mine.has(skin.bone[o + k]) ? x : 0), 0);
    },
    measured = measureLeg(body, side, {
      lowY: 0.035,
      highY: 0.222,
      mine: (x, y, z, v) => x > 0.002 && z < -0.05 && y < 0.27 && owns(v) > (y > 0.16 ? 90 : 40),
    }),
    { mid, found } = measured,
    tube = legTube(measured, side),
    near = makeNearSkin(
      body.pos,
      normals,
      Array.from({ length: skin.pos.length / 3 }, (_, v) => v).filter(
        (v) => skin.pos[v * 3 + 2] < 0.0 && skin.pos[v * 3 + 1] > 0.03 && skin.pos[v * 3] * side > -0.012,
      ),
      0.024 * S,
    ),
    loft = body.legs[0].loft,
    furAt = (y) => 0.002 + thick * 0.6 + loft * mix(0.35, 0.6, smooth(0.09, 0.2, y / S)) * (1 - 0.7 * tight);
  // 1. 관의 위쪽 끝: 몸판의 밑단을 꼬리 옆에서 배까지 따라가고, 배에서 두 다리 사이를 지나 꼬리로 돌아온다
  const at = (c) => {
      const col = side > 0 ? c : (COLS - c) % COLS,
        e = (ROWS - 1) * COLS + col,
        p = spot(e),
        over = spot(e, 0.004),
        lap = spot(e - LAP * COLS, -(thick * 0.9 + 0.001)),
        [s, q] = body.polar(...p);
      return { p, lap, up: unit(over.map((v, k) => v - p[k])), s: clamp(s, 0, body.total), c: q };
    },
    hem = Array.from({ length: Math.round(TOP * GROIN) - TAIL + 1 }, (_, k) => at(TOP - TAIL - k)),
    slit = SLIT.map(([x, y, z]) => pushed(body.at([x * side, y, z]))),
    first = hem[0],
    last = hem.at(-1),
    way = [last.p, ...slit.map(({ p }) => p), first.p];
  /** 살 밖으로 옷감의 두께만큼 민 자리 */
  function pushed(p, off = furAt(p[1])) {
    const v = near.find(...p);
    if (v < 0) return { p, up: [side, 0, 0] };
    const n = [0, 1, 2].map((k) => normals[v * 3 + k]);
    return { p: p.map((x, k) => x + n[k] * Math.max(0, off - near.off)), up: n };
  }
  const sideMost = hem.reduce((best, { p }, k) => (Math.abs(p[0]) > Math.abs(hem[best].p[0]) ? k : best), 0),
    hemFar = lengthsOf(hem.map(({ p }) => p)),
    slitFar = lengthsOf(way),
    ring = Array.from({ length: AROUND }, (_, e) => {
      const turn = e / AROUND;
      if (turn <= TO || turn >= FROM) {
        // 밑단 위. 가장 바깥쪽 자리가 방향 0에 온다
        const far =
            turn >= FROM
              ? mix(0, hemFar[sideMost], (turn - FROM) / (1 - FROM))
              : mix(hemFar[sideMost], hemFar.at(-1), turn / TO),
          { k, t } = seat(hemFar, far),
          [a, b] = [hem[k], hem[k + 1]];
        return {
          p: a.p.map((v, i) => mix(v, b.p[i], t)),
          lap: a.lap.map((v, i) => mix(v, b.lap[i], t)),
          up: unit(a.up.map((v, i) => mix(v, b.up[i], t))),
          s: mix(a.s, b.s, t),
          c: a.c,
          open: false,
        };
      }
      const { k, t } = seat(slitFar, ((turn - TO) / (FROM - TO)) * slitFar.at(-1)),
        from = (i) => way[clamp(i, 0, way.length - 1)],
        p = curveAt(from(k - 1), from(k), from(k + 1), from(k + 2), t),
        on = pushed(p, furAt(p[1])),
        [s, c] = body.polar(...on.p);
      return { ...on, s: clamp(s, 0, body.total), c, open: true };
    });
  // 2. 자리: 위쪽 끝에서 다리를 감싸는 관으로 서서히 옮겨 간다
  const crotch = Math.min(...ring.map(({ p }) => p[1])),
    hip = mix(crotch, hem[sideMost].p[1], 0.2), // 바지가 갈라지는 높이. 가랑이보다 조금 위다
    long = (size.legCm ?? size.backCm * (legs.share ?? USUAL)) / 100,
    ankle = mid[0][1],
    cuffY = clamp(hip - long, ankle, crotch - 0.02 * S),
    spare = Math.max(0, long - (hip - cuffY)), // 발목에 걸려 남는 길이
    { cuff = 0 } = legs,
    from = cuff ? Math.round(DOWN * (1 - cuff)) : DOWN + FOLD + 1,
    legAround = legs.aroundShare ? (legs.aroundShare * size.chestCm) / 100 : 0,
    whole = { pos: [], uv: [], edge: [], binds: [] },
    weigh = weigher(body, found);
  const rows = [ring.map(({ p, up, lap }) => lap ?? p.map((v, k) => v - up[k] * (thick * 0.8 + 0.001)))];
  for (let i = 0; i <= DOWN + FOLD; i++) {
    const over = Math.max(0, i - DOWN),
      t = clamp(i / DOWN, 0, 1);
    rows.push(
      ring.map(({ p, up }, e) => {
        const turn = e / AROUND,
          y = mix(p[1], cuffY, t ** 1.08) + over * 0.004,
          fur = furAt(y),
          snug = cuff ? smooth(from - 1, from + 1, i) : 0,
          // 넉넉한 바지통. 다리 둘레보다 남는 만큼 뜨고 끝에서는 오므라든다
          ease = roomy(y) * smooth(0.1, 0.5, t) * (1 - 0.75 * smooth(0.8, 1, t)),
          bunch = (0.0018 + spare * 0.12) * S * Math.sin(t * 34 + Math.sin(turn * 6.283 + 1) * 1.4) * smooth(0.45, 0.8, t) * (1 - snug),
          off = fur + ease * (1 - 0.9 * snug) + bunch - over * (thick * 0.6 + 0.0008),
          on = tube(y, turn, off),
          k = smooth(0, 0.55, t),
          q = [mix(p[0], on[0], k), y, mix(p[2], on[2], k)];
        if (!over && i) {
          const v = near.find(...q);
          if (v >= 0 && near.off < fur) for (let a = 0; a < 3; a++) q[a] += normals[v * 3 + a] * (fur - near.off);
        }
        return i ? q : p.map((v, a) => v - up[a] * thick * 0.1);
      }),
    );
  }
  /** 바지통이 그 높이의 다리보다 넓은 만큼(m) */
  function roomy(y) {
    if (!legAround) return 0.004 * S;
    const u = clamp((y - mid[0][1]) / (mid.at(-1)[1] - mid[0][1]), 0, 1) * (measured.wide.length - 1),
      row = measured.wide[Math.round(u)],
      r = row.reduce((sum, v) => sum + v, 0) / row.length;
    return clamp(legAround / (2 * Math.PI) - r - furAt(y), 0.001 * S, 0.02 * S);
  }
  soften(rows, DOWN);
  tauten(rows, Math.round(DOWN * 0.35) + 1, from < DOWN ? from - 2 : DOWN + 1);
  // 고르게 다듬는 동안 허벅지 속으로 들어간 자리를 다시 밖으로 민다
  for (let i = 2; i <= DOWN; i++)
    for (const q of rows[i])
      for (let n = 0; n < 3; n++) {
        const v = near.find(...q),
          least = 0.7 * furAt(q[1]);
        if (v < 0 || near.off >= least) break;
        for (let a = 0; a < 3; a++) q[a] += normals[v * 3 + a] * (least - near.off);
      }
  // 3. 무늬와 뼈
  const round = around(rows[DOWN + 1]);
  rows.forEach((row, n) => {
    const i = n - 1,
      t = clamp(i / DOWN, 0, 1),
      binds = row.map((p, e) => weigh(p, ring[e], t));
    ringWise(binds, smooth(0.5, 0.95, t));
    for (let c = 0; c <= AROUND; c++) {
      const e = c % AROUND;
      whole.pos.push(...row[e]);
      whole.edge.push(i < 0 ? 0.6 : mix(0.8, 1, smooth(0, 0.006, ring[e].p[1] - row[e][1])), 9);
      whole.binds.push(binds[e]);
      whole.uv.push(
        ...(fabric.cut?.("leg", c / AROUND, t) ??
          fabric.piece(round[(c + AROUND / 2) % (AROUND + 1)] * 100, (row[e][1] - cuffY) * 100 + 2)),
      );
    }
  });
  const slice = (a, b, how, more = {}) => {
    const cut = (list, n) => list.slice((a + 1) * (AROUND + 1) * n, (b + 2) * (AROUND + 1) * n);
    return { pos: cut(whole.pos, 3), uv: cut(whole.uv, 2), edge: cut(whole.edge, 2), binds: cut(whole.binds, 1), cols: AROUND + 1, rows: b - a + 1, flip: side > 0, how, net: true, ...more };
  };
  const end = DOWN + FOLD,
    look = stitchOf(item.material),
    line = (row) => Array.from({ length: AROUND + 1 }, (_, c) => [row, c]),
    sewn = look ? [line(cuff ? from + 0.6 : DOWN - 1.5)] : [],
    parts = cuff
      ? [slice(-1, from, [0, 0], { sewn }), slice(from, end, [item.material.trim ? 1 : 0, 0])]
      : [slice(-1, end, [0, 0], { sewn })],
    open = ring.filter(({ open }) => open).map(({ p }) => p);
  const style = item.shape.bind?.leg;
  if (style) parts.push(bindCuff(rows, whole.binds, DOWN + 1, style, S));
  return { parts, rims: [...rows[DOWN + 1], ...open] };
}

const lengthsOf = (line) =>
  line.reduce((out, p, k) => [...out, k ? out[k - 1] + Math.hypot(...p.map((v, i) => v - line[k - 1][i])) : 0], []);
const seat = (far, want) => {
  let k = 0;
  while (k < far.length - 2 && far[k + 1] < want) k++;
  return { k, t: clamp((want - far[k]) / (far[k + 1] - far[k] || 1), 0, 1) };
};
/** 점 b와 c 사이를 매끈하게 잇는다 */
const curveAt = (a, b, c, d, t) =>
  b.map((v, n) => v + 0.5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * v + 4 * c[n] - d[n] + t * (3 * (v - c[n]) + d[n] - a[n]))));
