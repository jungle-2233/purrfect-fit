// 마우스가 가리키는 털 밑의 살을 찾고, 손이 닿은 자리의 털과 살을 누른다. 살은 셰이더가 움직이므로 같은 계산을 여기서 한 번 더 해서 지금 자세의 살을 구한다.
import * as THREE from 'three';

const FUR = 0.05 * 0.72; // 살의 aWgt.w가 1일 때 그 자리 털의 두께(m). dog.js의 CAST_VERT와 같다
const SPOTS = 3; // 지금 누르는 자리와, 손이 지나간 뒤 털이 다시 일어나는 자리 둘

/** 셰이더에 넣는 값. uTouch = [누르는 가운데, 정도], uInto = [누르는 방향, 손의 반지름], uRub = 털이 쓸리는 방향 × 정도 */
export const touchUniforms = () => ({
  uTouch: { value: Array.from({ length: SPOTS }, () => new THREE.Vector4(0, 0, 0, 0)) }, uInto: { value: Array.from({ length: SPOTS }, () => new THREE.Vector4(0, 0, 0, 1)) },
  uRub: { value: Array.from({ length: SPOTS }, () => new THREE.Vector3()) }, uHeld: { value: 0 },
  uEyes: { value: [0, 1].map(() => new THREE.Vector4(0, 0, 0, 0)) }, // 지금 두 눈의 자리와 반지름. 눈 둘레를 누르면 눈알이 튀어나와 보이므로 그 둘레는 누르지 않는다
  uMaw: { value: [0, 1].map(() => new THREE.Vector4(0, 0, 0, 0)) }, // 지금 혀뿌리와 아래턱 앞 끝의 자리, 혀의 크기. 턱을 누르면 혀가 턱을 뚫고 나오므로 혀를 감싼 살은 누르지 않는다
});

// sunk = 살과 옷이 눌리는 거리(옷에도 쓴다. clothes/cloth-shader.js), brushed = 털 한 올이 살 쪽으로 눕고 손이 가는 쪽으로 쓸리는 것.
// 짧은 털도 움푹 들어간 살에 묻혀 맨살이 드러나지 않게 살짝 띄운다
export const TOUCH_GLSL = /* glsl */ `
uniform vec4 uTouch[${SPOTS}], uInto[${SPOTS}]; uniform vec3 uRub[${SPOTS}]; uniform float uHeld; uniform vec4 uEyes[2], uMaw[2];
float near(int i, vec3 p) { vec3 d = p - uTouch[i].xyz; float k = exp(-dot(d, d) / (uInto[i].w * uInto[i].w)) * uTouch[i].w; for (int e = 0; e < 2; e++) k *= smoothstep(1.3, 3.2, distance(p, uEyes[e].xyz) / max(uEyes[e].w, 1e-5)); return k; }
// 혀에서 떨어진 만큼 0~1
float offTongue(vec3 p) { vec3 a = uMaw[0].xyz, way = uMaw[1].xyz - a, to = p - a; return smoothstep(.018, .045, length(to - way * clamp(dot(to, way) / max(dot(way, way), 1e-8), 0., 1.)) / max(uMaw[0].w, 1e-5)); }
vec3 sunk(vec3 p) {
  if (uHeld <= 0.) return p; vec3 to = vec3(0.);
  for (int i = 0; i < ${SPOTS}; i++) if (uTouch[i].w > 0.) { float k = near(i, p); to += (uInto[i].xyz * .36 + uRub[i] * .16) * uInto[i].w * k; }
  return p + to * offTongue(p);
}
// 눌린 옷의 겉면이 기우는 쪽
vec3 dent(vec3 p) { vec3 s = vec3(0.); if (uHeld > 0.) for (int i = 0; i < ${SPOTS}; i++) if (uTouch[i].w > 0.) { vec3 away = p - uTouch[i].xyz; away -= uInto[i].xyz * dot(away, uInto[i].xyz); s -= away / uInto[i].w * near(i, p) * 1.1; } return s; }
// r = 털뿌리, o = 뿌리에서 이 점까지. dark = 손 밑의 그늘, slope = 움푹한 자리의 가장자리가 기우는 쪽
vec3 brushed(vec3 r, vec3 o, out float dark, out vec3 slope) {
  dark = 0.; slope = vec3(0.);
  for (int i = 0; i < ${SPOTS}; i++) if (uTouch[i].w > 0.) {
    float k = near(i, r), size = length(o); if (k < .01 || size < 1e-6) continue; vec3 away = r - uTouch[i].xyz; away -= uInto[i].xyz * dot(away, uInto[i].xyz);
    vec3 low = o - uInto[i].xyz * (dot(o, uInto[i].xyz) + size * .3) + (uRub[i] * .7 + away / uInto[i].w * .12) * size; low *= size / max(length(low), 1e-6);
    float on = min(1., k * 1.35); o = mix(o, low, on) - uInto[i].xyz * uInto[i].w * .06 * on; dark = max(dark, min(1., k * 1.7)); slope -= away / uInto[i].w * k * 1.8;
  }
  return o;
}`;

/** @param skin 살 { pos, nor, idx, bone, wgt } @param covered 그 점이 옷 밑인지 */
export function createFeel({ motion, skin, uniforms: U, covered = () => false }) {
  const n = skin.pos.length / 3, rest = new Float32Array(n * 3), fluff = new Float32Array(n * 3), over = new Float32Array(n * 3); let at0 = -1, unit = 1;
  const light = new Set(['head', 'jaw', 'earL', 'earR', 'tail0', 'tail1', 'tail2', 'tail3'].map(name => motion.names.indexOf(name))), spot = [0, 0, 0], trunk = []; for (let i = 0; i < n; i += 5) if (!light.has(skin.bone[i * 4])) trunk.push(i); // 몸통과 다리의 점들
  const spots = U.uTouch.value.map(() => ({ at: new THREE.Vector3(), into: new THREE.Vector3(), rub: new THREE.Vector3(), k: 0 })); let turn = 0;

  /** 치수가 바뀌었을 때 서 있는 자리를 다시 구한다 */
  function fit(place, scale, long = 1) {
    unit = scale; for (let i = 0; i < n; i++) { rest.set(place([skin.pos[i * 3], skin.pos[i * 3 + 1], skin.pos[i * 3 + 2]]), i * 3); const f = skin.wgt[i * 4 + 3] / 255 * FUR * scale * long / 127; for (let k = 0; k < 3; k++) fluff[i * 3 + k] = skin.nor[i * 4 + k] * f; } at0 = -1;
  }
  /** 점 i를 지금 자세로 옮긴다. thick = 살이면 0, 털 겉면이면 1 */
  function put(i, thick, out, o) {
    const M = motion.now, { bone, wgt } = skin, r = i * 3, q = i * 4, x = rest[r] + fluff[r] * thick, y = rest[r + 1] + fluff[r + 1] * thick, z = rest[r + 2] + fluff[r + 2] * thick, a = wgt[q] / 255, b = wgt[q + 1] / 255; let X = 0, Y = 0, Z = 0;
    for (let k = 0; k < 3; k++) { const s = k === 0 ? a : k === 1 ? b : 1 - a - b; if (s < 0.004) continue; const m = bone[q + k] * 12; X += s * (M[m] * x + M[m + 1] * y + M[m + 2] * z + M[m + 3]); Y += s * (M[m + 4] * x + M[m + 5] * y + M[m + 6] * z + M[m + 7]); Z += s * (M[m + 8] * x + M[m + 9] * y + M[m + 10] * z + M[m + 11]); }
    out[o] = X; out[o + 1] = Y; out[o + 2] = Z;
  }
  function pose() { if (at0 === motion.time) return; at0 = motion.time; for (let i = 0; i < n; i++) put(i, 1, over, i * 3); }
  /** 광선이 처음 닿는 털 겉면. { at: 그 밑의 살, over: 털 겉면, normal: 바깥쪽, dressed: 옷에 덮였는지, bone: 가장 많이 따라가는 뼈, rest: 처음 모형에서의 자리 } */
  function touch({ origin: O, direction: D }) {
    pose(); let best = Infinity, hit = -1, U0 = 0, V0 = 0; const I = skin.idx, P = over;
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], e1 = P[b] - ax, e2 = P[b + 1] - ay, e3 = P[b + 2] - az, f1 = P[c] - ax, f2 = P[c + 1] - ay, f3 = P[c + 2] - az;
      const p1 = D.y * f3 - D.z * f2, p2 = D.z * f1 - D.x * f3, p3 = D.x * f2 - D.y * f1, det = e1 * p1 + e2 * p2 + e3 * p3; if (Math.abs(det) < 1e-14) continue; const inv = 1 / det, t1 = O.x - ax, t2 = O.y - ay, t3 = O.z - az, u = (t1 * p1 + t2 * p2 + t3 * p3) * inv; if (u < 0 || u > 1) continue;
      const q1 = t2 * e3 - t3 * e2, q2 = t3 * e1 - t1 * e3, q3 = t1 * e2 - t2 * e1, v = (D.x * q1 + D.y * q2 + D.z * q3) * inv; if (v < 0 || u + v > 1) continue; const t = (f1 * q1 + f2 * q2 + f3 * q3) * inv; if (t > 0 && t < best) { best = t; hit = i; U0 = u; V0 = v; }
    }
    if (hit < 0) return null; const c = [I[hit], I[hit + 1], I[hit + 2]], w = [1 - U0 - V0, U0, V0], sum = (A, at) => new THREE.Vector3(...[0, 1, 2].map(k => c.reduce((s, i, j) => s + A[at(i, j) + k] * w[j], 0)));
    const flesh = new Float32Array(9); c.forEach((i, j) => put(i, 0, flesh, j * 3)); const e = (j) => new THREE.Vector3(flesh[j * 3] - flesh[0], flesh[j * 3 + 1] - flesh[1], flesh[j * 3 + 2] - flesh[2]), normal = e(1).cross(e(2)).normalize(), big = c[w.indexOf(Math.max(...w))]; if (normal.dot(D) > 0) normal.negate();
    return { at: sum(flesh, (i, j) => j * 3), over: sum(over, (i) => i * 3), normal, dressed: covered(big), bone: motion.names[skin.bone[big * 4]], rest: sum(skin.pos, (i) => i * 3) };
  }
  /** 매 장면. held = 지금 닿은 자리({ at, normal, rub }) 또는 null. 손이 옮겨 가면 지나온 자리의 털은 서서히 일어난다 */
  function press(held, dt, radius = 0.042) {
    const wide = radius * unit, s = spots[turn]; if (held) {
      if (s.k > 0.35 && s.at.distanceTo(held.at) > wide * 0.75) { turn = (turn + 1) % spots.length; const next = spots[turn]; next.at.copy(held.at); next.into.copy(held.normal).negate(); next.rub.copy(held.rub); next.k = Math.min(next.k, 0.2); }
      const now = spots[turn], f = 1 - Math.exp(-dt * 22); if (now.k <= 0) { now.at.copy(held.at); now.into.copy(held.normal).negate(); } now.at.lerp(held.at, f); now.into.lerp(held.normal.clone().negate(), 1 - Math.exp(-dt * 12)).normalize(); now.rub.lerp(held.rub, 1 - Math.exp(-dt * 14)); now.k += (1 - now.k) * (1 - Math.exp(-dt * 13));
    }
    let most = 0; spots.forEach((q, i) => { if (!held || i !== turn) { q.k *= Math.exp(-dt * 4.2); q.rub.multiplyScalar(Math.exp(-dt * 5)); if (q.k < 0.01) q.k = 0; } most = Math.max(most, q.k); U.uTouch.value[i].set(q.at.x, q.at.y, q.at.z, q.k); U.uInto.value[i].set(q.into.x, q.into.y, q.into.z, wide); U.uRub.value[i].copy(q.rub); });
    U.uHeld.value = most; return most > 0;
  }
  /** 지금 자세(M)에서 몸통과 다리의 가장 낮은 높이. thick = 털이 눌리고 남은 두께(0~1). 고개를 들고 눕기 때문에 머리와 꼬리는 뺀다 */
  function lowest(thick) {
    let low = Infinity; for (const i of trunk) { put(i, thick, spot, 0); low = Math.min(low, spot[1]); } return low;
  }
  /** 서 있을 때 등의 가장 높은 높이(back)와, 머리 겉면의 점들(head) [높이, 앞뒤, ...]. 등을 대고 누울 때 고개를 얼마나 들지 정하는 데 쓴다 */
  function crown(thick) {
    const heads = ['head', 'jaw'].map(name => motion.names.indexOf(name)), head = []; let back = 0;
    for (const i of trunk) back = Math.max(back, rest[i * 3 + 1] + fluff[i * 3 + 1] * thick);
    for (let i = 0; i < n; i += 5) if (heads.includes(skin.bone[i * 4])) head.push(rest[i * 3 + 1] + fluff[i * 3 + 1] * thick, rest[i * 3 + 2] + fluff[i * 3 + 2] * thick);
    return { back, head };
  }
  /** 서 있을 때의 겉. 치수를 맞춘 살에 털을 thick(0~1)만큼 얹은 점들 [x, y, z, ...] */
  const shell = (thick) => rest.map((v, i) => v + fluff[i] * thick);
  return { fit, touch, press, lowest, crown, shell };
}
