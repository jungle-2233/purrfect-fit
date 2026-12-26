// 옷을 그리는 셰이더. 뼈와 빛 계산은 animated/dog.js의 것을 함께 쓴다.
import * as THREE from "three";

export const clothUniforms = () => ({
  uCloth: { value: null },
  uLining: { value: new THREE.Color() },
  uBump: { value: 1 },
  uWeave: { value: null }, // 옷감의 결(weave.js). 빨강 = 몸판, 초록 = 시보리
  uGrain: { value: new THREE.Vector4() }, // 무늬 그림의 가로·세로가 결 그림 몇 장인지, 도드라지는 정도, 골이 어두운 정도
  uTrim: { value: new THREE.Vector4() }, // 시보리의 같은 값
  uGloss: { value: new THREE.Vector2() }, // 매끈하게 빛나는 정도, 가장자리가 보송하게 밝은 정도
});

// aEdge = 주름 골의 그늘(1 = 없음), 앞다리 구멍까지의 거리(m). aFree = 몸보다 늦게 따라오는 정도
// aTint = 사진 대신 쓰는 색. a = 0 사진, 0.5 색만(단추, 치맛단), 1 꼬인 실(술)
// aHow = 결의 종류(0 = 몸판, 1 = 시보리, 2 = 단추처럼 딱딱한 것), 몸에서 떨어진 부품인지(1 = 안쪽 면을 뒤로 물리지 않는다)
export const CLOTH_VERT = /* glsl */ `
in vec4 aBone, aTint; in vec3 aWgt, aNor; in vec2 aUv, aEdge, aHow; in float aFree; out vec3 vN, vP; out vec2 vU, vE; out vec4 vT; out float vH;
void main() {
  vec3 w = vec3(aWgt.xy, max(0., 1. - aWgt.x - aWgt.y)); mat3x4 A = NOW(aBone.xyz, w); vec4 h = vec4(puff(position, position, aWgt.z), 1.);
  vec3 p = mix(h * A, h * LATE(aBone.xyz, w), aFree); p.y = max(p.y, .002);
  vN = vec4(aNor, 0.) * A; vP = p; vU = aUv; vE = aEdge; vT = aTint; vH = aHow.x; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  // 옷 안쪽 면은 뒤로 물린다. 옷에 덮인 털과 살도 뒤로 물려 있어서(animated/dog.js), 그대로 두면 안쪽 면이 그 앞에 보인다
  float inner = smoothstep(0., .25, dot(normalize(vN), normalize(p - cameraPosition))) * (1. - step(.75, aTint.a)) * (1. - aHow.y);
  if (inner > 0.) { vec4 back = projectionMatrix * viewMatrix * vec4(p + normalize(p - cameraPosition) * inner * .026 * uFit.w, 1.); gl_Position.z = back.z / back.w * gl_Position.w; }
}`;
export const CLOTH_FRAG = /* glsl */ `
in vec3 vN, vP; in vec2 vU, vE; in vec4 vT; in float vH; out vec4 o; uniform sampler2D uCloth, uWeave; uniform vec3 uLining; uniform float uBump; uniform vec4 uGrain, uTrim; uniform vec2 uGloss;
vec3 photo(vec2 u) { vec3 c = texture(uCloth, u).rgb; return c * c; }
// 그림자의 가장자리를 부드럽게: 둘레를 돌며 여러 번 재서 평균한다
float softly(vec3 p) {
  float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283, sum = 0.;
  for (int i = 0; i < 10; i++) { float a = turn + float(i) * 2.4; sum += lit(p, vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / 10.) * .016); }
  return sum / 10.;
}
void main() {
  if (vE.y < 0.) discard;   // 앞다리 구멍
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); bool inside = !gl_FrontFacing, hard = vH > 1.5, trim = vH > .5;
  vec2 px = 2. / vec2(textureSize(uCloth, 0)); vec3 t = photo(vU); float l = dot(t, vec3(.4)), lx = dot(photo(vU + vec2(px.x, 0.)), vec3(.4)), ly = dot(photo(vU + vec2(0., px.y)), vec3(.4));
  vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 Tu = normalize(dx * uy.y - dy * ux.y + 1e-9), Tv = normalize(dy * ux.x - dx * uy.x + 1e-9);
  vec4 grain = trim ? uTrim : uGrain; vec2 at = vU * grain.xy, one = vec2(1. / 256.); vec3 g = vec3(texture(uWeave, at).rg, 0.), gx = vec3(texture(uWeave, at + vec2(one.x, 0.)).rg, 0.), gy = vec3(texture(uWeave, at + vec2(0., one.y)).rg, 0.);
  float knit = trim ? g.g : g.r, kx = (trim ? gx.g : gx.r) - knit, ky = (trim ? gy.g : gy.r) - knit;
  vec3 alb = t; float ao = 1., gloss = uGloss.x, fuzz = uGloss.y;
  if (vT.a > .75) { float twist = fract(vU.x * 2. + vU.y); alb = vT.rgb * vT.rgb * mix(.72, 1.08, smoothstep(0., .35, twist) * smoothstep(1., .65, twist)); }
  else if (inside) { N = -N; alb = vT.a > .25 ? vT.rgb * vT.rgb : uLining; ao = .75; gloss = 0.; }
  else {
    if (vT.a > .25) alb = vT.rgb * vT.rgb; else N = normalize(N - (Tu * (lx - l) + Tv * (ly - l)) * uBump);   // 무늬의 밝고 어두운 결로 올록볼록하게
    if (hard) { gloss = .22; fuzz = .02; }
    else { N = normalize(N - (Tu * kx + Tv * ky) * grain.z); ao = mix(1. - grain.w, 1., knit); alb *= mix(1. - grain.w * .35, 1., knit); }
  }
  ao *= mix(.55, 1., smoothstep(0., .0035, vE.y)) * vE.x;
  float s = softly(vP + N * .008 + uSun * .004); vec3 c = shade(alb, N, V, ao, s * .95);
  float rim = pow(1. - max(0., dot(N, V)), 4.); c += uKey * pow(max(0., dot(N, normalize(uSun + V))), hard ? 60. : 22.) * gloss * s * ao;
  o = vec4(tone(c + uSky * rim * .04 + uSky * alb * pow(1. - max(0., dot(N, V)), 2.5) * max(0., fuzz - .04) * ao), 1.);
}`;
export const CLOTH_SHADOW = "in vec2 vE; out vec4 o; void main() { if (vE.y < 0.) discard; o = vec4(1.); }";
