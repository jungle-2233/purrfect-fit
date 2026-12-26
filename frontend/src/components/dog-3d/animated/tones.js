// 색 있는 털과 흰 털이 함께 있는 강아지(시바견 등)의 두 색을 찾고, 사진 색을 넣을 때 흰 털과 번짐을 남긴다.
// 품종마다 숫자를 적지 않고 강아지 파일의 털 색에서 찾는다.
import * as THREE from 'three';

const STRANDS = 20000;
const PALE = 0.35; // 흰 털의 진하기(1 - 파랑) 한계
const GAP = 0.3; // 두 색의 진하기가 이만큼은 달라야 두 색으로 본다
const SHARE = 0.05; // 두 색이 각각 이만큼은 있어야 한다

/** 털 색(0~1을 제곱해 쓰는 값) → { pale, deep } 흰 털과 색 있는 털의 평균 색(선형). 한 가지 색의 강아지면 null */
export function readTones(col) {
  const every = Math.max(1, Math.floor(col.length / 4 / STRANDS)), coat = [];
  for (let i = 0; i < col.length; i += 4 * every) coat.push([0, 1, 2].map((k) => (col[i + k] / 255) ** 2));
  // 흰 털은 파랑이 많고, 황색·갈색·검은 털은 모두 파랑이 적다
  coat.sort((a, b) => b[2] - a[2]);
  const n = coat.length, sum = [0], mean = (from, to) => [0, 1, 2].map((k) => coat.slice(from, to).reduce((s, c) => s + c[k], 0) / (to - from));
  for (const c of coat) sum.push(sum.at(-1) + 1 - c[2]);
  let best = 0, cut = 0;
  for (let i = Math.ceil(n * SHARE); i <= n * (1 - SHARE); i++) { // 두 무리의 차이가 가장 뚜렷한 자리에서 나눈다
    const light = sum[i] / i, gap = (sum[n] - sum[i]) / (n - i) - light, clear = i * (n - i) * gap * gap;
    if (light < PALE && gap > GAP && clear > best) { best = clear; cut = i; }
  }
  if (!cut) return null;
  return { pale: mean(0, cut), deep: mean(cut, n) };
}

export const toneUniforms = () => ({
  uPale: { value: new THREE.Vector4(0, 0, 0, 0) }, // 흰 털의 평균 색과, 두 색 강아지인지(0 또는 1)
  uDeep: { value: new THREE.Vector3() }, // 색 있는 털의 평균 색
  uWhite: { value: new THREE.Vector4(0, 0, 0, 0) }, // 사진에서 읽은 흰 털의 색과 쓰는지
});

/**
 * 아래 TONE_GLSL의 twoTone과 같은 계산. 테스트에서 쓴다. 하나를 고치면 다른 하나도 똑같이 고친다.
 * alb = 원래 색, color = 사진의 털색, photoWhite = 사진의 흰 털 색(못 읽었으면 null). 모두 선형 [r, g, b]
 */
export function twoTone(alb, color, { pale, deep }, photoWhite = null) {
  const way = deep.map((v, i) => v - pale[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v)), one = [1, 1, 1];
  const k = clamp(dot(alb.map((v, i) => v - pale[i]), way) / dot(way, way), 0, 1), light = clamp(dot(alb, one) / dot(mix(pale, deep, k), one), 0.3, 1.3);
  const white = photoWhite ? photoWhite.map((v) => v * light) : mix(alb, pale.map((v) => v * light), Math.min(1, k * 4));
  return mix(white, color.map((v) => v * light), k);
}

/** 두 색 사이의 어디쯤인지(0 = 흰 털, 1 = 색 있는 털). 번진 자리는 그 사이 값이다. */
export const TONE_GLSL = /* glsl */`
uniform vec4 uPale, uWhite; uniform vec3 uDeep;
float toneOf(vec3 alb) { vec3 way = uDeep - uPale.rgb; return clamp(dot(alb - uPale.rgb, way) / dot(way, way), 0., 1.); }
// 색 있는 털만 사진 색으로 바꾼다. 원래의 번짐과 올마다 다른 밝기는 남긴다
vec3 twoTone(vec3 alb, vec3 color) {
  float k = toneOf(alb), light = clamp(dot(alb, vec3(1.)) / dot(mix(uPale.rgb, uDeep, k), vec3(1.)), .3, 1.3);
  vec3 white = mix(alb, uPale.rgb * light, min(1., k * 4.));   // 번진 자리에서는 원래의 황색을 걷어 낸다
  return mix(mix(white, uWhite.rgb * light, uWhite.a), color * light, k);
}`;
