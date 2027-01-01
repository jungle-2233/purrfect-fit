// 옷을 그리는 셰이더. 뼈와 빛 계산은 animated/dog.js의 것을 함께 쓴다.
import * as THREE from "three";
import { SWING_GLSL, swingUniforms } from "./swing.js";

export const clothUniforms = () => ({
  uCloth: { value: null },
  uLining: { value: new THREE.Color() },
  uBump: { value: 1 },
  uWeave: { value: null }, // 옷감의 결(weave.js). 빨강 = 몸판, 초록 = 시보리
  uGrain: { value: new THREE.Vector4() }, // 무늬 그림의 가로·세로가 결 그림 몇 장인지, 도드라지는 정도, 골이 어두운 정도
  uTrim: { value: new THREE.Vector4() }, // 시보리의 같은 값
  uMoves: { value: null }, // 자세마다 옷감을 더 옮길 거리(moves.js)
  ...swingUniforms(),
  uLick: { value: 0 }, // 핥으려고 숙인 정도(0~1)
  uWalk: { value: 0 }, // 걷는 정도(0~1)
  uAhead: { value: new THREE.Vector4(0, 0, 0, 0) }, // 다리(앞 왼쪽·오른쪽, 뒤 왼쪽·오른쪽)를 앞으로 뻗은 때의 모양을 섞는 몫(stride.js)
  uUnder: { value: new THREE.Vector4(0, 0, 0, 0) }, // 다리가 몸 밑을 지날 때의 모양을 섞는 몫
  uBehind: { value: new THREE.Vector4(0, 0, 0, 0) }, // 다리를 뒤로 민 때의 모양을 섞는 몫. 셋을 더하면 걷는 정도이다
  uThread: { value: 0.0005 }, // 박음질 실 굵기의 반(m). stitches.js
  uMark: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 0)) }, // 목·가슴·등에 칠할 색과 진한 정도(fit-map.js)
  uSpot: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 1)) }, // 칠할 자리: 면의 방향(y, z), 면의 자리, 폭의 반
  uGloss: { value: new THREE.Vector2() }, // 매끈하게 빛나는 정도, 가장자리가 보송하게 밝은 정도
});

// 옷감의 점 id를 지금 자세로 옮긴다. rest·nor = 서 있을 때의 자리와 겉을 보는 방향, late = 몸보다 늦게 따라오는 정도. stitches.js도 같이 쓴다
export const POSED = /* glsl */ `
uniform highp sampler2D uMoves;
${SWING_GLSL}
vec4 moved(int id, int k) { int n = id * 8 + k, wide = textureSize(uMoves, 0).x; return texelFetch(uMoves, ivec2(n % wide, n / wide), 0); }
void posed(int id, vec3 rest, vec3 nor, vec3 bone, vec2 wgt, float breath, float late, out vec3 p, out vec3 face) {
  // 자세의 정도만큼 옷감을 옮긴다
  if (uLick > 0. || uWalk > 0.) {
    vec4 a = moved(id, 0), b = moved(id, 1); int leg = int(a.w + .5); vec3 k = vec3(uAhead[leg], uUnder[leg], uBehind[leg]) * b.w;
    rest += a.xyz * uLick + moved(id, 2).xyz * k.x + moved(id, 4).xyz * k.y + moved(id, 6).xyz * k.z; nor += b.xyz * uLick + moved(id, 3).xyz * k.x + moved(id, 5).xyz * k.y + moved(id, 7).xyz * k.z;
  }
  vec3 w = vec3(wgt, max(0., 1. - wgt.x - wgt.y)); mat3x4 A = NOW(bone, w); vec4 h = vec4(puff(rest, rest, breath), 1.);
  p = h * A; if (late > 0.) p = mix(p, h * LATE(bone, w), late); face = vec4(nor, 0.) * A; if (uSwings > 0.) swung(id, rest, nor, A, p, face); if (uHeld > 0.) { face = normalize(face) + dent(p); p = sunk(p); } p.y = max(p.y, .002);
}`;
// 끼거나 남는 부위의 옷감 색을 바꾼다. 옷감의 밝고 어두운 결은 남긴다. vR = 서 있을 때의 자리. fur.js도 같이 쓴다
export const MARKED = /* glsl */ `
in vec3 vR; uniform vec4 uMark[3], uSpot[3];
vec3 marked(vec3 alb) {
  for (int i = 0; i < 3; i++) if (uMark[i].a > 0.) { float far = abs(dot(vR.yz, uSpot[i].xy) - uSpot[i].z) / uSpot[i].w; alb = mix(alb, uMark[i].rgb * (.55 + .9 * dot(alb, vec3(.4))), uMark[i].a * (1. - smoothstep(.45, 1., far))); }
  return alb;
}`;
// aEdge = 주름 골의 그늘(1 = 없음), 앞다리 구멍까지의 거리(m. 10보다 크면 안쪽에도 겉감을 댄 카라). aFree = 몸보다 늦게 따라오는 정도
// aTint = 사진 대신 쓰는 색. a = 0 사진, 0.5 색만(단추, 치맛단), 1 꼬인 실(술)
// aHow = 결의 종류(0 = 몸판, 1 = 시보리, 2 = 단추처럼 딱딱한 것, 2.3 = 둘레가 비치는 쇠, 3 = 결을 모양으로 이미 만든 천), 몸에서 떨어진 부품인지(1 = 안쪽 면을 뒤로 물리지 않는다)
export const CLOTH_VERT = /* glsl */ `
in vec4 aBone, aTint; in vec3 aWgt, aNor; in vec2 aUv, aEdge, aHow; in float aFree; out vec3 vN, vP; out vec2 vU, vE; out vec4 vT; out float vH; out vec3 vR;
${POSED}
void main() {
  vec3 p; posed(gl_VertexID, position, aNor, aBone.xyz, aWgt.xy, aWgt.z, aFree, p, vN);
  vP = p; vU = aUv; vE = aEdge; vT = aTint; vH = aHow.x; vR = position; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  // 옷 안쪽 면은 뒤로 물린다. 옷에 덮인 털과 살도 뒤로 물려 있어서(animated/dog.js), 그대로 두면 안쪽 면이 그 앞에 보인다
  float inner = smoothstep(0., .25, dot(normalize(vN), normalize(p - cameraPosition))) * (1. - step(.75, aTint.a)) * (1. - aHow.y);
  if (inner > 0.) { vec4 back = projectionMatrix * viewMatrix * vec4(p + normalize(p - cameraPosition) * inner * .026 * uFit.w, 1.); gl_Position.z = back.z / back.w * gl_Position.w; }
}`;
export const CLOTH_FRAG = /* glsl */ `
in vec3 vN, vP; in vec2 vU, vE; in vec4 vT; in float vH; out vec4 o; uniform sampler2D uCloth, uWeave; uniform vec3 uLining; uniform float uBump; uniform vec4 uGrain, uTrim; uniform vec2 uGloss;
${MARKED}
vec3 photo(vec2 u) { vec3 c = texture(uCloth, u).rgb; return c * c; }
// 그림자의 가장자리를 부드럽게: 둘레를 돌며 여러 번 재서 평균한다
float softly(vec3 p) {
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.283, sum = 0.;   // 옆 점과 고르게 다른 값이라 점박이로 보이지 않는다
  for (int i = 0; i < 10; i++) { float a = turn + float(i) * 2.4; sum += lit(p, vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / 10.) * .016); }
  return sum / 10.;
}
void main() {
  if (vE.y < 0.) discard;   // 앞다리 구멍
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); bool inside = !gl_FrontFacing, hard = vH > 1.5 && vH < 2.5, ready = vH > 2.5, trim = vH > .5;
  vec2 px = 2. / vec2(textureSize(uCloth, 0)); vec3 t = photo(vU); float l = dot(t, vec3(.4)), lx = dot(photo(vU + vec2(px.x, 0.)), vec3(.4)), ly = dot(photo(vU + vec2(0., px.y)), vec3(.4));
  vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 Tu = normalize(dx * uy.y - dy * ux.y + 1e-9), Tv = normalize(dy * ux.x - dx * uy.x + 1e-9);
  vec4 grain = trim ? uTrim : uGrain; vec2 at = vU * grain.xy, one = vec2(1. / 256.); vec3 g = vec3(texture(uWeave, at).rg, 0.), gx = vec3(texture(uWeave, at + vec2(one.x, 0.)).rg, 0.), gy = vec3(texture(uWeave, at + vec2(0., one.y)).rg, 0.);
  float knit = trim ? g.g : g.r, kx = (trim ? gx.g : gx.r) - knit, ky = (trim ? gy.g : gy.r) - knit;
  vec3 alb = t; float ao = 1., gloss = uGloss.x, fuzz = uGloss.y;
  if (vT.a > .75) { float twist = fract(vU.x * 2. + vU.y); alb = vT.rgb * vT.rgb * mix(.72, 1.08, smoothstep(0., .35, twist) * smoothstep(1., .65, twist)); }
  else if (inside && vE.y < 10.) { N = -N; alb = vT.a > .25 ? vT.rgb * vT.rgb : mix(uLining, vec3(dot(uLining, vec3(.4))) + .05, .25); ao = .9; gloss = 0.; }
  else {
    if (inside) N = -N;
    if (vT.a > .25) alb = vT.rgb * vT.rgb; else N = normalize(N - (Tu * (lx - l) + Tv * (ly - l)) * uBump);   // 무늬의 밝고 어두운 결로 올록볼록하게
    if (hard) { gloss = .22; fuzz = .02; if (vH > 2.1) { gloss = .6; vec3 R = reflect(-V, N); alb *= .28 + .95 * smoothstep(-.15, .75, R.y) + .5 * smoothstep(.75, .95, R.y) - .4 * smoothstep(.1, .3, R.y) * smoothstep(.55, .35, R.y); } }   // 쇠에는 밝은 하늘과 어두운 땅이 비친다
    else if (ready) { gloss = 0.; fuzz = .1; }
    else { N = normalize(N - (Tu * kx + Tv * ky) * grain.z); ao = mix(1. - grain.w, 1., knit); alb *= mix(1. - grain.w * .35, 1., knit); }
  }
  if (!hard) alb = marked(alb);
  ao *= mix(.55, 1., smoothstep(0., .0035, vE.y)) * vE.x;
  float s = softly(vP + N * .008 + uSun * .004); if (inside) s = mix(.35, 1., s);   // 안쪽은 그늘이어도 천을 뚫고 들어온 빛이 있어 아주 검지는 않다
  vec3 c = shade(alb, N, V, ao, s * .95);
  float rim = pow(1. - max(0., dot(N, V)), 4.); vec3 sheen = mix(vec3(1.), alb / max(max(alb.r, alb.g), max(alb.b, .02)), .55);   // 옷감의 광택은 옷 색을 띤다. 흰빛만 넓게 더하면 뿌연 얼룩으로 보인다
  c += uKey * sheen * pow(max(0., dot(N, normalize(uSun + V))), hard ? 60. : 30. + 90. * gloss) * gloss * s * ao;
  c += uSky * rim * .04 + uSky * alb * pow(1. - max(0., dot(N, V)), 2.5) * max(0., fuzz - .04) * ao;
  // 마지막 색 보정(tone)은 겉에서 반사된 흰빛 4%를 뺀다. 옷감에는 그 빛을 따로 안 넣었으므로 미리 더해 두어야 진한 색이 사진보다 더 진해지지 않는다
  float low = max(0., min(c.r, min(c.g, c.b)) * uExposure);
  o = vec4(tone(c + (low < .04 ? sqrt(low / 6.25) - low : .04) / uExposure), 1.);
}`;
export const CLOTH_SHADOW = "in vec2 vE; out vec4 o; void main() { if (vE.y < 0.) discard; o = vec4(1.); }";
