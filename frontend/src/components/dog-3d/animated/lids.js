// 눈꺼풀. 눈을 덮는 것을 따로 만들지 않고, 눈 둘레의 살과 털을 눈 위로 끌어온다. 깜빡일 때도 감을 때도 털 그대로 덮인다.
// 웃을 때는 아래쪽 살이 볼이 올라가듯 밀려 올라오고 위쪽 살은 살짝만 내려와, 원래 눈이 초승달처럼 남는다.
// 살과 털은 셰이더가, 눈꺼풀 끝의 어두운 테는 여기서 같은 계산으로 옮긴다.
import * as THREE from 'three';

const YAW = Math.atan(1 / 2.4), HOLE = 0.86, OUT = 1.10, RIM = 1.13; // 눈이 바깥쪽을 보는 각도. 나머지는 눈알 반지름의 배수: 눈구멍의 크기, 눈꺼풀과 테가 눈알 앞으로 나오는 거리
// 눈꺼풀 끝의 [가운데 높이, 옆으로 갈수록 내려가는 정도]: 웃을 때의 아래와 위, 그냥 감았을 때 만나는 줄
const LOW = [0.10, 0.34], HIGH = [0.66, 0.78], MEET = [-0.34, -0.30];

/** uEye = 왼쪽 눈의 가운데와 반지름(치수를 맞춘 뒤, 뼈를 따라가기 전의 자리), uLids = [웃는 정도, 감은 정도] */
export const lidUniforms = () => ({ uEye: { value: new THREE.Vector4(0, 0, 0, 0) }, uLids: { value: new THREE.Vector2(0, 0) } });

const f = (v) => v.toFixed(4), curve = ([a, b]) => `(${f(a)} - ${f(b)} * x2)`;
export const LID_GLSL = /* glsl */ `
uniform vec4 uEye; uniform vec2 uLids;
vec3 lidded(vec3 p) {
  if (uLids.x + uLids.y <= 0. || uEye.w <= 0.) return p; float s = p.x < 0. ? -1. : 1.; vec3 d = (vec3(p.x * s, p.yz) - uEye.xyz) / uEye.w; if (dot(d, d) > 9.) return p;
  vec3 q = vec3(d.x * ${f(Math.cos(YAW))} - d.z * ${f(Math.sin(YAW))}, d.y, d.x * ${f(Math.sin(YAW))} + d.z * ${f(Math.cos(YAW))}); float up = q.y < 0. ? -1. : 1., x2 = q.x * q.x, hole = up * sqrt(max(0., ${f(HOLE * HOLE)} - x2));
  float to = mix(mix(hole, q.y < 0. ? ${curve(LOW)} : ${curve(HIGH)}, uLids.x), mix(${curve(MEET)}, ${curve(LOW)}, uLids.x), uLids.y), away = max(0., (q.y - hole) * up), wide = max(0., abs(q.x) - .8) / .55;
  float k = smoothstep(-.25, .15, q.z) * exp(-wide * wide), rho; q.y += (to - hole) * exp(-away * away * 1.1) * k; rho = dot(q.xy, q.xy); if (rho < ${f(OUT * OUT)}) q.z = max(q.z, mix(q.z, sqrt(${f(OUT * OUT)} - rho), k * min(1., max(uLids.x, uLids.y * 4.))));
  d = uEye.xyz + vec3(q.x * ${f(Math.cos(YAW))} + q.z * ${f(Math.sin(YAW))}, q.y, -q.x * ${f(Math.sin(YAW))} + q.z * ${f(Math.cos(YAW))}) * uEye.w; return vec3(d.x * s, d.yz);
}`;

/** 위와 같은 계산 */
function lidded([x, y, z], { x: ex, y: ey, z: ez, w: r }, smile, shut) {
  const s = x < 0 ? -1 : 1, c = Math.cos(YAW), n = Math.sin(YAW), dx = (x * s - ex) / r, dz = (z - ez) / r, mix = (a, b, t) => a + (b - a) * t; let qx = dx * c - dz * n, qy = (y - ey) / r, qz = dx * n + dz * c;
  const up = qy < 0 ? -1 : 1, x2 = qx * qx, at = ([a, b]) => a - b * x2, hole = up * Math.sqrt(Math.max(0, HOLE * HOLE - x2)), to = mix(mix(hole, at(qy < 0 ? LOW : HIGH), smile), mix(at(MEET), at(LOW), smile), shut);
  const away = Math.max(0, (qy - hole) * up), wide = Math.max(0, Math.abs(qx) - 0.8) / 0.55, e = Math.min(1, Math.max(0, (qz + 0.25) / 0.4)), k = e * e * (3 - 2 * e) * Math.exp(-wide * wide);
  qy += (to - hole) * Math.exp(-away * away * 1.1) * k; const rho = qx * qx + qy * qy; if (rho < RIM * RIM) qz = Math.max(qz, mix(qz, Math.sqrt(RIM * RIM - rho), k * Math.min(1, Math.max(smile, shut * 4))));
  return [(ex + (qx * c + qz * n) * r) * s, ey + qy * r, ez + (-qx * n + qz * c) * r];
}

/** 왼쪽 눈알의 가운데와 반지름. 두 눈의 점이 한 덩어리에 들어 있다 */
function leftEye(P, out) {
  const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < P.length; i += 3) if (P[i] > 0) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
  return out.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.max(...hi.map((v, k) => v - lo[k])) / 2);
}

/** @param eyes 눈알의 점 @param rims 눈꺼풀 테의 점(geometry의 position) */
export function createLids({ eyes, rims, uniforms: { uEye, uLids } }) {
  let rest = rims.array.slice(), was = -1;
  return {
    /** 치수가 바뀌어 눈이 옮겨졌을 때 */
    fit() { leftEye(eyes.array, uEye.value); rest = rims.array.slice(); was = -1; },
    /** shut = 감은 정도, smile = 웃는 정도(둘 다 0~1) */
    set(shut, smile) {
      const k = Math.min(1, shut / 0.8); uLids.value.set(smile, k); if (was === k * 2 + smile * 5) return; was = k * 2 + smile * 5;
      for (let i = 0; i < rest.length; i += 3) rims.array.set(k + smile > 0 ? lidded([rest[i], rest[i + 1], rest[i + 2]], uEye.value, smile, k) : rest.subarray(i, i + 3), i); rims.needsUpdate = true;
    },
  };
}
