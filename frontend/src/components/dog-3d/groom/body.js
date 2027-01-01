// 강아지의 몸을 재서 컷의 모양을 놓을 자리를 찾는다. 사진으로 만든 강아지마다 몸이 달라서, 품종별로 정해 둔 값 대신 살과 뼈를 직접 잰다.
// 자리는 모두 치수를 맞춘 몸(fit.js의 fitPos)을 전체 크기로 나눈 값(m)이다. 털의 길이는 이 크기에서 재야 맞다.
import { fitPos } from "../animated/fit.js";
import { EARS, readCut } from "./cuts.js";
import { clamp, mix, rank, unit } from "./shapes.js";

/** 미용 부위의 번호. 0 몸, 1 다리, 2 머리, 3 귀, 4 꼬리 */
const partOf = (bone) =>
  /^ear/.test(bone) ? 3 : /^(head|jaw)/.test(bone) ? 2 : /^tail/.test(bone) ? 4 : /^(fore|fmeta|fpaw|shin|hmeta|hpaw)/.test(bone) ? 1 : 0;

/** 뼈마다 미용 부위의 번호 */
export const partsOf = (bones) => bones.map(({ name }) => partOf(name));

/** 몸을 재서 컷의 모양을 놓을 자리를 찾는다: 머리통, 주둥이, 눈, 코, 네 다리의 가운데 줄 */
export function readBody({ meta, a }, fit) {
  const at = (p) => fitPos(fit, p).map((v) => v / fit.scale);
  const n = a.sPos.length / 3, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set(at([a.sPos[i * 3], a.sPos[i * 3 + 1], a.sPos[i * 3 + 2]]), i * 3);
  const middle = (list, side) => {
    const sum = [0, 0, 0]; let count = 0;
    for (let i = 0; i < list.length; i += 3) if (!side || list[i] * side > 0) { const p = at([list[i], list[i + 1], list[i + 2]]); p.forEach((v, k) => (sum[k] += v)); count++; }
    return sum.map((v) => v / count);
  };
  const eyes = [1, -1].map((side) => middle(a.EyeRest ?? a.EyeP, side)), nose = middle(a.NoseP);
  const parts = partsOf(meta.bones), bone = Object.fromEntries(meta.bones.map((b) => [b.name, at(b.at)]));
  // 머리통: 귀와 주둥이를 뺀 머리 살의 폭, 높이, 앞뒤
  const skull = [[], [], []], snout = [[], []];
  for (let i = 0; i < n; i++) {
    if (parts[a.sBone[i * 4]] !== 2 || a.sWgt[i * 4] < 200) continue;
    const p = pos.subarray(i * 3, i * 3 + 3);
    if (p[2] < eyes[0][2] - 0.004) p.forEach((v, k) => skull[k].push(v));
    else if (p[2] > (eyes[0][2] + nose[2]) / 2) { snout[0].push(Math.abs(p[0])); snout[1].push(p[1]); }
  }
  const trunk = [[], []]; for (let i = 0; i < n; i++) if (parts[a.sBone[i * 4]] === 0 && !/neck/.test(meta.bones[a.sBone[i * 4]].name)) { trunk[0].push(pos[i * 3 + 1]); trunk[1].push(pos[i * 3 + 2]); }
  const torso = { low: rank(trunk[0], 0.03), high: rank(trunk[0], 0.97), back: rank(trunk[1], 0.02), front: rank(trunk[1], 0.98) };
  const flesh = []; for (let i = 0; i < n; i++) if (parts[a.sBone[i * 4]] === 2 && a.sWgt[i * 4] > 200) flesh.push(...pos.subarray(i * 3, i * 3 + 3));
  const low = skull.map((s) => rank(s, 0.03)), high = skull.map((s) => rank(s, 0.97));
  const head = { at: [0, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2], half: [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2] };
  const muzzle = { at: [0, (rank(snout[1], 0.05) + rank(snout[1], 0.95)) / 2, mix(eyes[0][2], nose[2], 0.45)], half: [rank(snout[0], 0.92), (rank(snout[1], 0.95) - rank(snout[1], 0.05)) / 2, (nose[2] - eyes[0][2]) * 0.62] };
  const legs = [["fore", "fmeta", "fpaw"], ["shin", "hmeta", "hpaw"]].flatMap((names, back) => ["L", "R"].map((s) => {
    const [top, , foot] = names.map((k) => bone[k + s]), mid = bone[names[1] + s];
    return { back: !!back, top, mid, foot: [foot[0], 0, foot[2] + 0.004] };
  }));
  const axis = new Float64Array(4);
  for (const leg of legs) {
    const far = [];
    for (let i = 0; i < n; i++) if (parts[a.sBone[i * 4]] === 1 && pos[i * 3 + 1] > 0.03 && pos[i * 3 + 1] < leg.top[1] && pos[i * 3] * leg.top[0] > 0 && pos[i * 3 + 2] > 0 === !leg.back) { offAxis(leg, pos.subarray(i * 3, i * 3 + 3), axis); far.push(axis[1]); }
    leg.thick = rank(far, 0.7);
  }
  return { at, eyes, eye: Math.abs(rank(a.EyeP.filter((_, i) => i % 3 === 1), 0.98) - rank(a.EyeP.filter((_, i) => i % 3 === 1), 0.02)) / 2, nose, head, muzzle, legs, bone, parts, skull: flesh, torso, tail: tailLine(pos, a, parts, meta.bones, at), ears: earAxes(pos, a, parts, bone) };
}

/** 꼬리의 가운데 줄: 뿌리에서 끝까지의 점과 길이 */
function tailLine(pos, a, parts, bones, at) {
  const line = bones.filter((b) => /^tail/.test(b.name)).map((b) => at(b.at)); if (!line.length) return null;
  let tip = line.at(-1), far = 0; for (let i = 0; i < pos.length / 3; i++) if (parts[a.sBone[i * 4]] === 4) { const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], d = Math.hypot(p[0] - line.at(-1)[0], p[1] - line.at(-1)[1], p[2] - line.at(-1)[2]); if (a.sBone[i * 4] === bones.findLastIndex((b) => /^tail/.test(b.name)) && d > far) { far = d; tip = p; } }
  line.push(tip); const run = [0]; for (let i = 1; i < line.length; i++) run.push(run[i - 1] + Math.hypot(...line[i].map((v, k) => v - line[i - 1][k])));
  const total = run.at(-1) || 1e-6;
  return { total, spot(t) { const want = t * total; let i = 1; while (i < line.length - 1 && run[i] < want) i++; const u = (want - run[i - 1]) / (run[i] - run[i - 1] || 1e-6); return line[i].map((v, k) => mix(line[i - 1][k], v, u)); },
    /** 자리 p가 꼬리의 어디쯤인지(0 뿌리 ~ 1 끝) */
    where(p) {
      let least = Infinity, t = 0;
      for (let i = 1; i < line.length; i++) {
        const A = line[i - 1], B = line[i], dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], l2 = dx * dx + dy * dy + dz * dz || 1e-9, u = clamp(((p[0] - A[0]) * dx + (p[1] - A[1]) * dy + (p[2] - A[2]) * dz) / l2, 0, 1);
        const D = (p[0] - A[0] - dx * u) ** 2 + (p[1] - A[1] - dy * u) ** 2 + (p[2] - A[2] - dz * u) ** 2;
        if (D < least) { least = D; t = (run[i - 1] + u * Math.sqrt(l2)) / total; }
      }
      return t;
    },
  };
}

/** 귀마다 가운데, 긴 쪽·넓은 쪽·얇은 쪽의 방향과 반지름 */
function earAxes(pos, a, parts, bone) {
  return [1, -1].map((side) => {
    const list = []; for (let i = 0; i < pos.length / 3; i++) if (parts[a.sBone[i * 4]] === 3 && a.sWgt[i * 4] > 150 && pos[i * 3] * side > 0) list.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    if (list.length < 20) return null;
    const at = [0, 1, 2].map((k) => list.reduce((s, p) => s + p[k], 0) / list.length), C = [0, 1, 2].map((i) => [0, 1, 2].map((j) => list.reduce((s, p) => s + (p[i] - at[i]) * (p[j] - at[j]), 0) / list.length));
    const times = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]), main = (M, v) => { for (let i = 0; i < 60; i++) v = unit(times(M, v)); return v; };
    const root = Object.entries(bone).find(([name, q]) => /^ear/.test(name) && q[0] * side > 0)?.[1] ?? [at[0], at[1] + 0.02, at[2]], long = main(C, unit([0.2, 1, 0.3])), u = long.map((v) => v * Math.sign(long.reduce((s, x, k) => s + x * (at[k] - root[k]), 0) || 1)), l = times(C, u).reduce((s, v, k) => s + v * u[k], 0), D = C.map((r, i) => r.map((v, j) => v - l * u[i] * u[j])), v = main(D, unit([0.1, 0.3, 1])), w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const axes = [u, v, w], half = axes.map((x) => { const d = list.map((p) => (p[0] - at[0]) * x[0] + (p[1] - at[1]) * x[1] + (p[2] - at[2]) * x[2]); const lo = rank(d, 0.03), hi = rank(d, 0.97); for (let k = 0; k < 3; k++) at[k] += (x[k] * (lo + hi)) / 2; return (hi - lo) / 2; });
    return { at, axes, half, isUp: u[1] > 0.3, spread: u[1] < -0.3 ? (Math.atan2(u[0] * side, -u[1]) * 180) / Math.PI : 0 };
  });
}

/** 다리 가운데 줄에서 본 자리 p. out에 [높이(0 발 ~ 1 다리 위), 가운데 줄에서 떨어진 거리, 그 방향의 x, z]를 적는다 */
export function offAxis({ top, mid, foot }, p, out) {
  const t = clamp(p[1] / top[1], 0, 1.3), m = mid[1] / top[1], low = t < m, u = low ? t / m : (t - m) / (1 - m), a = low ? foot : mid, b = low ? mid : top;
  const x = p[0] - mix(a[0], b[0], u), z = p[2] - mix(a[2], b[2], u), far = Math.sqrt(x * x + z * z) || 1e-9;
  out[0] = t; out[1] = far; out[2] = x / far; out[3] = z / far;
}

const FOLDED = 0.4; // 머리에 묻는 컷에서 선 귀를 접는 크기. 그대로 두면 귀 끝이 머리털 밖으로 솟는다
export const LONGER = 1.7; // 지금 털보다 이만큼까지는 늘려서 모양을 채운다
const longest = (ears) => Math.max(...ears.map((ear) => ear?.half[0] ?? 0));

/** 이 강아지에게 맞춘 귀 모양. 머리털이 접은 귀보다 짧은 강아지는 귀를 묻으면 잘린 것처럼 보여서 그대로 둔다. 선 귀(포메, 스피츠)는 끝만 동그랗게 다듬는다 */
export function earsOf({ ears }, coat, cut) {
  const own = readCut(cut).ears;
  if (own.own) return own;
  if (!own.hidden && ears.some((ear) => ear?.isUp)) return EARS.up;
  return own.hidden && coat.face * LONGER < longest(ears) * 2 * FOLDED ? EARS.short : own;
}

/**
 * 컷에 맞춘 귀의 자세
 * @param own 귀 모양(earsOf)
 * @returns hang 머리 쪽으로 붙이는 각도(-면 벌린다). 옆으로 벌어진 귀는 긴 털에 덮여 있을 때만 자연스러워서 붙인다. 선 귀는 벌리면 머리털에 묻히므로 조금만 벌린다. size 귀의 크기. 선 귀는 묻거나 그대로 두거나 둘 중 하나다
 */
export function earPose({ ears, head }, { out = 0, size = 1, hidden, own }) {
  if (own) return { hang: 0, size: 1 };
  const list = ears.filter(Boolean), spread = list.reduce((sum, ear) => sum + ear.spread, 0) / (list.length || 1), isUp = list.some((ear) => ear.isUp);
  const inside = isUp ? FOLDED : clamp((head.half[1] * 0.62) / (longest(ears) || 1), FOLDED, 1); // 늘어진 귀는 끝이 머리털 밑으로 나오지 않을 만큼만 접는다
  return { hang: isUp ? -out * 0.3 : clamp(spread - 4, 0, 24) - out, size: hidden ? Math.min(size, inside) : isUp ? Math.max(size, 1) : size };
}
