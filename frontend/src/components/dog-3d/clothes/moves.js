// 움직일 때의 옷 모양. 뼈만 따라가면 핥거나 걸을 때 옷감이 접혀 겹치고 몸 속으로 들어간다.
// 그래서 옷을 만들 때 크게 움직인 자세 몇 가지에서 옷감을 몸 밖에 고르게 펴 두고, 셰이더가 자세의 정도만큼 섞는다.
import * as THREE from "three";
import { makeClothGrid } from "./cloth-grid.js";
import { length3, mix, smooth } from "./grid.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";
import { nearest } from "./nearest.js";
import { coarse, follow, makeNet, samePlaces, sewnPairs, sleeveLines } from "./net.js";
import { facing } from "./pack.js";
import { relax } from "./relax.js";
import { ride, ridersOf } from "./ride.js";

/** 미리 보는 자세. 걷기의 stride는 왼쪽 앞다리를 앞으로 뻗은 때(뒷다리는 몸 밑을 지난다), 뒤로 민 때(뒷다리는 앞으로 뻗는다), 왼쪽 뒷다리를 뒤로 민 때(앞다리는 몸 밑을 지난다) */
export const KEY_POSES = {
  lick: { lick: 1 },
  reach: { walk: 1, stride: 0.25 },
  push: { walk: 1, stride: 0.87 },
  kick: { walk: 1, stride: 0.6 },
};
const ROOM = 0.012; // 살에서 이만큼 뜬 옷은 움직일 때 더 붙을 수 있다(m)
const APART = 0.03; // 서 있을 때 닿아 있던 살에서 이보다 먼 살은 다른 곳의 살로 본다(m)
const OUT = /^(jaw|ear|tail|shin|hmeta|hpaw|fmeta|fpaw)/; // 옷이 닿지 않는 뼈
const LEGS = /^(shin|hmeta)/; // 올인원은 여기까지 덮는다
const MEET = 0.02; // 한가운데에서 이만큼(m)까지는 두 다리의 값을 섞는다
const WIDTH = 1024; // 자료 그림의 가로. 점 하나가 여덟 칸을 쓴다
const TEXELS = 8;

/** 뼈마다의 행렬(now)로 점 v를 옮기는 3×4 행렬을 m에 담는다 */
function blend(now, bone, wgt, v, m) {
  const w0 = wgt[v * 3],
    w1 = wgt[v * 3 + 1];
  for (let j = 0; j < 12; j++) m[j] = 0;
  for (let k = 0; k < 3; k++) {
    const w = k === 0 ? w0 : k === 1 ? w1 : Math.max(0, 1 - w0 - w1);
    if (!w) continue;
    const o = bone[v * 4 + k] * 12;
    for (let j = 0; j < 12; j++) m[j] += now[o + j] * w;
  }
}
const carry = (m, p, o, to, q) => {
  for (let k = 0; k < 3; k++)
    to[q + k] = m[k * 4] * p[o] + m[k * 4 + 1] * p[o + 1] + m[k * 4 + 2] * p[o + 2] + m[k * 4 + 3];
};

/** 옷이 닿을 수 있는 살의 점과 방향, 뼈 */
function readSkin(body) {
  const { bone, wgt } = body.dog.skin,
    out = body.dog.meta.bones.map((b) => OUT.test(b.name) && !(body.legged && LEGS.test(b.name))),
    list = [];
  for (let v = 0; v < bone.length / 4; v++) {
    const o = v * 4,
      far =
        (out[bone[o]] ? wgt[o] : 0) +
        (out[bone[o + 1]] ? wgt[o + 1] : 0) +
        (out[bone[o + 2]] ? 255 - wgt[o] - wgt[o + 1] : 0);
    if (far < 128) list.push(v);
  }
  const share = new Float32Array((bone.length / 4) * 3);
  for (const v of list) for (let k = 0; k < 2; k++) share[v * 3 + k] = wgt[v * 4 + k] / 255;
  return { list, bone, share, nor: skinNormals(body.dog.skin) };
}

/**
 * @param sewn pack.js가 묶은 옷, parts = 그 조각들. net이 true인 조각이 옷감이다
 * @param toRim 점마다 옷이 열린 가장자리까지의 거리(cloth-grid.js)
 * @param poseAt (KEY_POSES의 값) => 뼈마다의 행렬(motion.js)
 * @returns poses: 자세마다 뼈의 행렬(now)과 그 자세의 옷(grid). picture: 점마다 여덟 칸짜리 자료 그림: 핥기, 앞으로 뻗은 때, 몸 밑을 지날 때, 뒤로 민 때마다 [옮길 거리, 겉을 보는 방향의 차이]. 첫 칸의 네 번째 값 = 따라가는 다리 번호 + 그 정도
 */
export function* makeMoves(body, sewn, parts, toRim, poseAt) {
  let first = 0;
  const nets = [];
  for (const p of parts) {
    if (p.net) nets.push({ first, cols: p.cols, rows: p.rows, seam: p.seam ?? 0, limb: p.limb });
    first += p.pos.length / 3;
  }
  const total = sewn.pos.length / 3,
    net = makeNet(sewn, nets),
    pairs = sewnPairs(net),
    ties = follow(sewn, net, parts),
    welds = samePlaces(sewn.pos, nets),
    riders = ridersOf(sewn, parts),
    sleeves = sleeveLines(net),
    fore = (side) => body.dog.meta.bones.findIndex((b) => b.name === (side > 0 ? "foreL" : "foreR")) * 12,
    rough = coarse(sewn, net),
    skin = readSkin(body),
    rest = makeNearSkin(body.pos, skin.nor, skin.list),
    room = ROOM * body.scale,
    home = Int32Array.from(net.ids, (_, n) => rest.find(...net.pos.subarray(n * 3, n * 3 + 3))), // 서 있을 때 가장 가까운 살
    gap = Float32Array.from(home, (v, n) =>
      v < 0 ? room : Math.min(room, rest.lift(v, ...net.pos.subarray(n * 3, n * 3 + 3))),
    ),
    /** 자세가 바뀌어 다른 곳의 살(몸판에 닿은 앞다리)과 만났는지 */
    met = (n, v) => {
      const [a, b, p] = [v * 3, home[n] * 3, body.pos];
      return b < 0 || length3(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) > APART;
    },
    m = new Float32Array(12);
  /** 자세 하나에서 [옮길 거리, 방향의 차이]를 서 있는 자세의 좌표로. pulled = 다리가 몸 쪽으로 뻗어 눌리는 소매들 */
  const solve = (now, pulled) => {
    const at = new Float32Array(net.ids.length * 3),
      [flesh, out] = [new Float32Array(body.pos.length), new Float32Array(body.pos.length)];
    net.ids.forEach((v, n) => {
      blend(now, sewn.bone, sewn.wgt, v, m);
      carry(m, net.pos, n * 3, at, n * 3);
    });
    for (const v of skin.list) {
      blend(now, skin.bone, skin.share, v, m);
      carry(m, body.pos, v * 3, flesh, v * 3);
      m[3] = m[7] = m[11] = 0;
      carry(m, skin.nor, v * 3, out, v * 3);
      const l = length3(out[v * 3], out[v * 3 + 1], out[v * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) out[v * 3 + k] /= l;
    }
    const touch = makeNearSkin(flesh, out, skin.list);
    touch.nor = out;
    touch.met = met;
    const down = pulled.map((s) => ({ ...s, axis: [1, 5, 9].map((k) => -now[fore(s.side) + k]) })), // 다리가 뻗은 쪽
      D = relax(net, pairs, at, touch, gap, room, down),
      placed = new Float32Array(total * 3),
      far = new Float32Array(total * 3),
      turn = new Float32Array(total * 3);
    for (let v = 0; v < total; v++) {
      blend(now, sewn.bone, sewn.wgt, v, m);
      carry(m, sewn.pos, v * 3, placed, v * 3);
      for (let q = 0; q < 4; q++)
        for (let k = 0; k < 3; k++) far[v * 3 + k] += D[ties.near[v * 4 + q] * 3 + k] * ties.part[v * 4 + q];
    }
    for (const { v, share, near } of ties.sewnTo)
      for (let k = 0; k < 3; k++) {
        const panel = near.reduce((sum, [n, w]) => sum + D[n * 3 + k] * w, 0);
        far[v * 3 + k] = mix(far[v * 3 + k], panel, share);
      }
    for (const same of welds)
      for (let k = 0; k < 3; k++) {
        const middle = same.reduce((sum, v) => sum + far[v * 3 + k], 0) / same.length;
        for (const v of same) far[v * 3 + k] = middle;
      }
    for (let o = 0; o < total * 3; o++) placed[o] += far[o];
    ride(riders, placed, far);
    const faces = facing(placed, sewn.index, parts);
    for (let v = 0; v < total; v++) {
      blend(now, sewn.bone, sewn.wgt, v, m);
      undo(m, far, v * 3, far);
      undo(m, faces, v * 3, turn);
      const l = length3(turn[v * 3], turn[v * 3 + 1], turn[v * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) turn[v * 3 + k] = turn[v * 3 + k] / l - sewn.nor[v * 3 + k];
    }
    return { now, far, turn, grid: makeClothGrid({ ...sewn, index: rough, pos: placed, nor: faces }, toRim) };
  };
  const made = {};
  for (const [name, pose] of Object.entries(KEY_POSES)) {
    yield; // 자세마다 화면에 차례를 넘긴다(turns.js)
    made[name] = solve(poseAt(pose), pose.lick ? sleeves : []);
  }
  yield;
  return { picture: toPicture(body, sewn, made, mirror(sewn.pos, parts)), poses: made };
}

/** 3×4 행렬의 앞 3×3을 거꾸로 푼다 */
function undo(m, p, o, to) {
  const a = m[0],
    b = m[1],
    c = m[2],
    d = m[4],
    e = m[5],
    f = m[6],
    g = m[8],
    h = m[9],
    i = m[10],
    A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g,
    det = a * A + b * B + c * C || 1e-9,
    x = p[o] / det,
    y = p[o + 1] / det,
    z = p[o + 2] / det;
  to[o] = A * x + (c * h - b * i) * y + (b * f - c * e) * z;
  to[o + 1] = B * x + (a * i - c * g) * y + (c * d - a * f) * z;
  to[o + 2] = C * x + (b * g - a * h) * y + (a * e - b * d) * z;
}

/**
 * 다리는 왼쪽만 움직인 자세를 보았으므로, 오른쪽은 왼쪽의 값을 뒤집어 쓴다.
 * 가슴과 배의 한가운데는 두 다리의 값이 만나는 곳이라, 한쪽 다리가 앞에 있을 때 다른 쪽은 뒤에 있다고 보고 반씩 섞는다
 */
function toPicture(body, { pos }, { lick, reach, push, kick }, twin) {
  const total = pos.length / 3,
    high = Math.ceil((total * TEXELS) / WIDTH),
    data = new Uint16Array(WIDTH * high * 4),
    S = body.scale,
    middle = body.at([0, 0.2, -0.03])[2],
    half = THREE.DataUtils.toHalfFloat,
    back = Uint32Array.from(twin, (_, v) => v); // 왼쪽 점마다 오른쪽의 짝
  for (let v = 0; v < total; v++) if (pos[v * 3] < 0) back[twin[v]] = v;
  for (let v = 0; v < total; v++) {
    const x = pos[v * 3],
      z = pos[v * 3 + 2],
      front = z > middle,
      left = x >= 0,
      own = smooth(-MEET * S, MEET * S, Math.abs(x)),
      share = smooth(0, 0.04 * S, Math.abs(z - middle)),
      steps = front ? [reach, kick, push] : [push, reach, kick],
      across = front ? [push, kick, reach] : [kick, reach, push], // 그때 반대쪽 다리
      near = left ? v : twin[v],
      far = left ? back[v] : v;
    /** n번째 칸에 점 near의 값(list)과 반대쪽 다리를 따른 점 far의 값(other)을 섞어 적는다. 왼쪽 다리의 값을 오른쪽에 쓸 때는 좌우를 뒤집는다 */
    const put = (n, list, other) => {
      const o = (v * TEXELS + n) * 4;
      for (let k = 0; k < 3; k++) {
        const mine = list[near * 3 + k] * (left || k ? 1 : -1);
        data[o + k] = half(own > 0.999 ? mine : mix(other[far * 3 + k] * (left && !k ? -1 : 1), mine, own));
      }
    };
    for (let k = 0; k < 3; k++) {
      data[v * TEXELS * 4 + k] = half(lick.far[v * 3 + k]);
      data[(v * TEXELS + 1) * 4 + k] = half(lick.turn[v * 3 + k]);
      put(2 + k * 2, steps[k].far, across[k].far);
      put(3 + k * 2, steps[k].turn, across[k].turn);
    }
    // 다리 번호: 앞 왼쪽 0, 앞 오른쪽 1, 뒤 왼쪽 2, 뒤 오른쪽 3
    data[v * TEXELS * 4 + 3] = half((front ? 0 : 2) + (left ? 0 : 1));
    data[(v * TEXELS + 1) * 4 + 3] = half(share);
  }
  const picture = new THREE.DataTexture(data, WIDTH, high, THREE.RGBAFormat, THREE.HalfFloatType);
  picture.needsUpdate = true;
  return picture;
}

/** 오른쪽 점마다 왼쪽의 짝. 몸판은 같은 줄의 반대쪽 칸, 소매는 반대쪽 소매의 같은 점이고, 짝이 없는 부품은 좌우를 뒤집었을 때 가장 가까운 점이다 */
function mirror(pos, parts) {
  const twin = Uint32Array.from({ length: pos.length / 3 }, (_, v) => v),
    left = Array.from(twin).filter((v) => pos[v * 3] >= 0),
    find = nearest(pos, left, 0.005), // 짝은 거의 같은 자리에 있어서 작은 칸만 보면 된다
    apart = (v, w) =>
      Math.hypot(pos[v * 3] + pos[w * 3], pos[v * 3 + 1] - pos[w * 3 + 1], pos[v * 3 + 2] - pos[w * 3 + 2]);
  let first = 0;
  const blocks = parts.map(({ cols, rows, pos: { length } }) => {
    first += length / 3;
    return { first: first - length / 3, cols, rows };
  });
  for (const { first, cols, rows } of blocks) {
    const across = (v) => v + cols - 1 - 2 * ((v - first) % cols),
      ways = [
        across,
        ...blocks.filter((b) => b.cols === cols && b.rows === rows).map((b) => (v) => b.first + v - first),
      ],
      some = [0.1, 0.35, 0.6, 0.85].map((t) => first + Math.round(t * (cols * rows - 1))),
      way = ways.find((to) => some.every((v) => apart(v, to(v)) < 0.001));
    for (let v = first; v < first + cols * rows; v++)
      if (pos[v * 3] < 0)
        twin[v] = way ? way(v) : find([-pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], 1)[0][1];
  }
  return twin;
}
