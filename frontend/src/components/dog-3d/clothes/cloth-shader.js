// 옷을 그리는 셰이더. 뼈와 빛 계산은 animated/dog.js의 것을 함께 쓴다.
import * as THREE from "three";

export const clothUniforms = () => ({
  uCloth: { value: null },
  uLining: { value: new THREE.Color() },
  uBump: { value: 1 },
});

// aTint.a = 1이면 사진 대신 aTint 색의 꼬인 실로 그린다(술). aFree = 몸보다 늦게 따라오는 정도
export const CLOTH_VERT = /* glsl */ `
in vec4 aBone, aTint; in vec3 aWgt, aNor; in vec2 aUv, aEdge; in float aFree; out vec3 vN, vP; out vec2 vU, vE; out vec4 vT;
void main() {
  vec3 w = vec3(aWgt.xy, max(0., 1. - aWgt.x - aWgt.y)); mat3x4 A = NOW(aBone.xyz, w); vec4 h = vec4(puff(position, position, aWgt.z), 1.);
  vec3 p = mix(h * A, h * LATE(aBone.xyz, w), aFree); p.y = max(p.y, .002);
  vN = vec4(aNor, 0.) * A; vP = p; vU = aUv; vE = aEdge; vT = aTint; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
export const CLOTH_FRAG = /* glsl */ `
in vec3 vN, vP; in vec2 vU, vE; in vec4 vT; out vec4 o; uniform sampler2D uCloth; uniform vec3 uLining; uniform float uBump;
vec3 photo(vec2 u) { vec3 c = texture(uCloth, u).rgb; return c * c; }
void main() {
  if (vE.y < 0.) discard;   // 앞다리 구멍
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); bool inside = !gl_FrontFacing;
  vec2 px = 2. / vec2(textureSize(uCloth, 0)); vec3 t = photo(vU); float l = dot(t, vec3(.4)), lx = dot(photo(vU + vec2(px.x, 0.)), vec3(.4)), ly = dot(photo(vU + vec2(0., px.y)), vec3(.4));
  vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 Tu = normalize(dx * uy.y - dy * ux.y + 1e-9), Tv = normalize(dy * ux.x - dx * uy.x + 1e-9);
  vec3 alb = t; float ao = 1.;
  if (vT.a > .5) { float twist = fract(vU.x * 2. + vU.y); alb = vT.rgb * vT.rgb * mix(.72, 1.08, smoothstep(0., .35, twist) * smoothstep(1., .65, twist)); }
  else if (inside) { N = -N; alb = uLining; ao = .4; }
  else N = normalize(N - (Tu * (lx - l) + Tv * (ly - l)) * uBump);   // 무늬의 밝고 어두운 결로 올록볼록하게
  ao *= mix(.55, 1., smoothstep(0., .0035, vE.y));
  float s = lit(vP + N * .008 + uSun * .004, vec2(0.)); vec3 c = shade(alb, N, V, ao, s * .95);
  o = vec4(tone(c + uSky * pow(1. - max(0., dot(N, V)), 4.) * .04), 1.);
}`;
export const CLOTH_SHADOW = "in vec2 vE; out vec4 o; void main() { if (vE.y < 0.) discard; o = vec4(1.); }";
