// 강아지 머리의 겉면을 잰다. 모자를 강아지마다 다른 머리, 귀, 눈, 털 두께에 맞추는 데 쓴다.
// 좌표: 치수를 맞춘 기본 자세(m, 위 +Y, 앞 +Z, 강아지의 왼쪽 +X). 고개를 움직이면 머리뼈의 행렬이 통째로 옮긴다.
import { fitPos } from "../animated/fit.js";
import { finish } from "../clothes/turns.js";

const AROUND = 72; // 가로로 재는 방향의 수
const DOWN = 36; // 정수리 ~ 턱 밑으로 재는 방향의 수
export const FINE = 180; // 겉면을 촘촘하게 볼 때 가로로 나눈 칸의 수
const REST = 200; // 이만큼 셈할 때마다 쉬어도 되는 자리를 둔다
const HAIRS = 60000; // 털 두께를 잴 때 보는 털의 수

export const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(...a);
export const unit = (a) => a.map((v) => v / (len(a) || 1));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 방향 → [가로 0~1(뒤통수에서 시작해 앞이 0.5), 세로 0~1(정수리 0, 턱 밑 1)]. FUR_COVER의 셰이더와 같은 계산이다 */
export const spot = ([x, y, z]) => [Math.atan2(x, z) / (2 * Math.PI) + 0.5, Math.acos(Math.min(1, Math.max(-1, y))) / Math.PI];
export const wayOf = (u, v) => {
  const a = (u - 0.5) * 2 * Math.PI,
    b = v * Math.PI;
  return [Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)];
};

/**
 * @param dog { meta, reach, skin: { pos, idx, bone, wgt }, fur, eye } eye = 두 눈의 점(기본 모형)
 * @param f fitDog의 결과
 */
export const measureHead = (dog, f) => finish(measuringHead(dog, f));

/** measureHead를 나눠서 한다(turns.js). 한 번에 재면 화면이 멈춘다 */
export function* measuringHead(dog, f) {
  const { meta, skin, fur } = dog,
    names = meta.bones.map((b) => b.name),
    isEar = names.map((n) => /^ear/.test(n)),
    isHead = names.map((n) => /^(head|jaw|neck2|ear)/.test(n)),
    isSkin = names.map((n, i) => isHead[i] || n === "neck1"), // 끈이 목덜미에도 닿는다
    n = skin.pos.length / 3,
    pos = new Float32Array(n * 3),
    ear = new Float32Array(n),
    head = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i % REST === 0) yield;
    pos.set(fitPos(f, [skin.pos[i * 3], skin.pos[i * 3 + 1], skin.pos[i * 3 + 2]]), i * 3);
    const o = i * 4,
      w = [skin.wgt[o] / 255, skin.wgt[o + 1] / 255];
    w.push(Math.max(0, 1 - w[0] - w[1]));
    w.forEach((v, k) => {
      if (isEar[skin.bone[o + k]]) ear[i] += v;
      if (isSkin[skin.bone[o + k]]) head[i] += v;
    });
  }
  const at = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];

  // 눈: 양쪽 눈의 가운데와 반지름
  const eyes = [1, -1].map((side) => {
    const own = [];
    for (let i = 0; i < dog.eye.length; i += 3) if (dog.eye[i] * side > 0) own.push(fitPos(f, [dog.eye[i], dog.eye[i + 1], dog.eye[i + 2]]));
    const range = [0, 1, 2].map((k) => [Math.min(...own.map((p) => p[k])), Math.max(...own.map((p) => p[k]))]);
    return { at: range.map(([a, b]) => (a + b) / 2), r: (range[1][1] - range[1][0]) / 2, front: range[2][1] };
  });
  const eyeY = (eyes[0].at[1] + eyes[1].at[1]) / 2,
    eyeZ = (eyes[0].at[2] + eyes[1].at[2]) / 2;

  // 머리통의 가운데: 눈높이에서, 눈과 뒤통수 사이
  const root = fitPos(f, meta.bones.find((b) => b.name === "head").at),
    middle = [0, eyeY, mix(root[2], eyeZ, 0.45)];

  // 가운데에서 방향마다 살까지의 거리. 위쪽은 가장 바깥 살, 아래쪽(목)은 가장 가까운 살을 쓴다
  const { idx } = skin,
    tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    if (t % (REST * 3) === 0) yield;
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    if (ear[a] + ear[b] + ear[c] > 0.2 || head[a] + head[b] + head[c] < 0.6) continue;
    tris.push([sub(at(a), middle), sub(at(b), middle), sub(at(c), middle)]);
  }
  const far = new Float32Array(AROUND * DOWN),
    near = new Float32Array(AROUND * DOWN).fill(1e9);
  for (const [t, tri] of tris.entries()) {
    if (t % REST === 0) yield;
    // 삼각형이 덮는 방향만 본다
    const s = tri.map((p) => spot(unit(p)));
    let [u0, u1] = [Math.min(...s.map((q) => q[0])), Math.max(...s.map((q) => q[0]))];
    const [v0, v1] = [Math.min(...s.map((q) => q[1])), Math.max(...s.map((q) => q[1]))];
    if (u1 - u0 > 0.5 || v0 < 0.04 || v1 > 0.96) [u0, u1] = [0, 0.9999];
    for (let j = Math.max(0, Math.floor(v0 * DOWN - 0.5)); j <= Math.min(DOWN - 1, Math.ceil(v1 * DOWN)); j++)
      for (let i = Math.max(0, Math.floor(u0 * AROUND - 0.5)); i <= Math.min(AROUND - 1, Math.ceil(u1 * AROUND)); i++) {
        const d = hit(wayOf((i + 0.5) / AROUND, (j + 0.5) / DOWN), tri);
        if (!d) continue;
        const k = j * AROUND + i;
        far[k] = Math.max(far[k], d);
        near[k] = Math.min(near[k], d);
      }
  }
  const bone = new Float32Array(AROUND * DOWN);
  for (let j = 0; j < DOWN; j++)
    for (let i = 0; i < AROUND; i++) {
      const k = j * AROUND + i;
      bone[k] = far[k] ? mix(far[k], near[k], smooth(0.5, 0.6, (j + 0.5) / DOWN)) : 0;
    }
  fill(bone);

  // 털이 살에서 얼마나 떠 있는지
  const lift = Array.from({ length: AROUND * DOWN }, () => []),
    { K } = meta,
    step = Math.max(1, Math.floor(fur.n / HAIRS)),
    most = fur.root instanceof Uint16Array ? 65535 : 255;
  for (let i = 0; i < fur.n; i += step) {
    if (i % (step * REST) === 0) yield;
    const o = i * 4,
      own = [fur.wgt[o] / 255, fur.wgt[o + 1] / 255];
    own.push(Math.max(0, 1 - own[0] - own[1]));
    if (own.reduce((s, w, k) => s + (isHead[fur.bone[o + k]] && !isEar[fur.bone[o + k]] ? w : 0), 0) < 0.6) continue;
    const from = fitPos(f, [0, 1, 2].map((k) => (fur.root[o + k] / most) * meta.size[k] + meta.lo[k])),
      long = (fur.root[o + 3] / most) * dog.reach * f.scale;
    let out = 0;
    const base = len(sub(from, middle));
    for (let p = 1; p < K; p++) {
      const v = fur.pts[i * K + p],
        tip = [v & 511, (v >> 9) & 511, (v >> 18) & 511].map((q, k) => from[k] + (q / 255 - 1) * long - middle[k]);
      out = Math.max(out, len(tip) - base);
    }
    const [u, v] = spot(unit(sub(from, middle)));
    lift[Math.min(DOWN - 1, Math.floor(v * DOWN)) * AROUND + Math.min(AROUND - 1, Math.floor(u * AROUND))].push(out);
  }
  const coat = Float32Array.from(lift, (list) => (list.length < 4 ? 0 : list.sort((a, b) => a - b)[Math.floor(list.length * 0.7)]));
  fill(coat);
  yield;
  blur(coat, 2);
  blur(bone, 1);
  for (const map of [coat, bone]) calmPoles(map);

  const read = (map, way) => {
    const [u, v] = spot(way),
      x = u * AROUND - 0.5,
      y = Math.min(DOWN - 1, Math.max(0, v * DOWN - 0.5)),
      i = Math.floor(x),
      j = Math.min(DOWN - 2, Math.floor(y)),
      cell = (a, b) => map[b * AROUND + ((a + AROUND) % AROUND)];
    return mix(mix(cell(i, j), cell(i + 1, j), x - i), mix(cell(i, j + 1), cell(i + 1, j + 1), x - i), y - j);
  };

  yield;

  // 귀뿌리: 머리통 바로 바깥의 귀 살이 놓인 방향들
  const ears = [1, -1].map((side) => {
    const own = [];
    for (let i = 0; i < n; i++) {
      if (ear[i] < 0.35 || pos[i * 3] * side < 0) continue;
      const d = sub(at(i), middle),
        way = unit(d);
      if (len(d) < read(bone, way) + 0.012 * f.scale) own.push(way);
    }
    if (own.length < 5) return null;
    const mid = unit(own.reduce((s, w) => add(s, w), [0, 0, 0])),
      wide = own.map((w) => Math.acos(Math.min(1, dot(w, mid)))).sort((a, b) => a - b);
    const r = wide[Math.floor(wide.length * 0.95)];
    return { way: mid, r, spots: own.filter((w) => dot(w, mid) > Math.cos(r)) };
  });
  const earTop = [1, -1].map((side) => {
    let best = -1;
    for (let i = 0; i < n; i++) if (ear[i] > 0.6 && pos[i * 3] * side > 0) best = Math.max(best, pos[i * 3 + 1]);
    return best;
  });

  yield;
  const earUp = Math.max(...earTop) > middle[1] + read(bone, [0, 1, 0]) + 0.012 * f.scale;

  // 방향마다 가장 먼 살(귀도 함께)까지의 거리. 살이 모자 위로 비집고 나오는 자리를 찾는 데 쓴다
  const peak = new Float32Array(FINE * FINE * 0.5);
  for (let t = 0; t < idx.length; t += 3) {
    if (t % (REST * 3) === 0) yield;
    const own = [idx[t], idx[t + 1], idx[t + 2]];
    if (own.every((i) => ear[i] < 0.07) && own.some((i) => head[i] < 0.5)) continue;
    const tri = own.map((i) => sub(at(i), middle)),
      steps = Math.ceil((Math.max(len(sub(tri[0], tri[1])), len(sub(tri[1], tri[2])), len(sub(tri[2], tri[0]))) / len(tri[0]) / (2 * Math.PI)) * FINE * 1.5);
    for (let a = 0; a <= steps; a++)
      for (let b = 0; b <= steps - a; b++) {
        const p = tri[0].map((v, k) => (v * a + tri[1][k] * b + tri[2][k] * (steps - a - b)) / Math.max(1, steps)),
          [u, v] = spot(unit(p)),
          k = Math.min(FINE / 2 - 1, Math.floor((v * FINE) / 2)) * FINE + Math.min(FINE - 1, Math.floor(u * FINE));
        peak[k] = Math.max(peak[k], len(p));
      }
  }

  return {
    middle,
    eyes,
    ears,
    /** 선 귀인지 */
    earUp,
    /** 귀까지 넣은 겉면의 거리를 담은 촘촘한 표. 가로 FINE칸, 세로 FINE/2칸 */
    peak,
    scale: f.scale,
    /** 가운데에서 그 방향의 겉면까지. press = 털 두께의 몇 배까지 눌리는지(0 = 살, 1 = 털끝) */
    reach: (way, press = 0) => read(bone, way) + read(coat, way) * press,
    coat: (way) => read(coat, way),
    on(way, press = 0, more = 0) {
      const w = unit(way);
      return add(middle, w, this.reach(w, press) + more);
    },
  };
}

/** 가운데(0,0,0)에서 way로 쏜 빛이 삼각형에 닿는 거리. 안 닿으면 0 */
function hit(way, [a, b, c]) {
  const e1 = sub(b, a),
    e2 = sub(c, a),
    p = cross(way, e2),
    det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return 0;
  const t = a.map((v) => -v),
    u = dot(t, p) / det;
  if (u < -1e-3 || u > 1.001) return 0;
  const q = cross(t, e1),
    v = dot(way, q) / det;
  if (v < -1e-3 || u + v > 1.001) return 0;
  const d = dot(e2, q) / det;
  return d > 0 ? d : 0;
}

/** 빈 칸(귀가 붙은 자리)을 둘레의 값으로 채운다 */
function fill(map) {
  for (let turn = 0; turn < 40; turn++) {
    const old = map.slice();
    let empty = 0;
    for (let j = 0; j < DOWN; j++)
      for (let i = 0; i < AROUND; i++) {
        if (old[j * AROUND + i] > 0) continue;
        let [sum, count] = [0, 0];
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const v = old[Math.min(DOWN - 1, Math.max(0, j + b)) * AROUND + ((i + a + AROUND) % AROUND)];
            if (v > 0) [sum, count] = [sum + v, count + 1];
          }
        if (count) map[j * AROUND + i] = sum / count;
        else empty++;
      }
    if (!empty) return;
  }
}

function blur(map, times) {
  for (let t = 0; t < times; t++) {
    const old = map.slice();
    for (let j = 0; j < DOWN; j++)
      for (let i = 0; i < AROUND; i++) {
        let sum = 0;
        for (const [a, b, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2]]) sum += w * old[Math.min(DOWN - 1, Math.max(0, j + b)) * AROUND + ((i + a + AROUND) % AROUND)];
        map[j * AROUND + i] = sum / 12;
      }
  }
}

/** 정수리와 턱 밑에서는 옆 칸이 거의 같은 방향이다. 넓게 고르게 해서 겉면이 주름지지 않게 한다 */
function calmPoles(map) {
  for (let j = 0; j < DOWN; j++) {
    const wide = Math.min(AROUND / 2, Math.round(1.2 / Math.sin(((j + 0.5) / DOWN) * Math.PI)) - 1),
      row = map.slice(j * AROUND, (j + 1) * AROUND);
    if (wide < 1) continue;
    for (let i = 0; i < AROUND; i++) {
      let sum = 0;
      for (let k = -wide; k < wide; k++) sum += row[(i + k + AROUND) % AROUND];
      map[j * AROUND + i] = sum / (wide * 2);
    }
  }
}
