// 블렌더로 만든 강아지를 불러와 뼈대에 붙이고 그린다. 털은 한 올씩 뼈를 따라 움직인다.
import * as THREE from 'three';
import { breedOf, motionOf, readDog } from './dog-file.js';
import { coarsen, lineUp } from './crowd.js';
import { createFeel, TOUCH_GLSL, touchUniforms } from './feel.js';
import { fitDog, fitPos, fitUniforms, FIT_GLSL } from './fit.js';
import { plant } from './gardener.js';
import { createLids, LID_GLSL, lidUniforms } from './lids.js';
import { applyLook, isLook, lookUniforms, LOOK_GLSL } from './look.js';
import { readBasis, toRatios } from './proportions.js';
import { readTones } from './tones.js';
import { createSalon, salonUniforms } from '../groom/salon.js';
import { clothUniforms } from '../clothes/cloth-shader.js';
import { backUniform } from '../clothes/back.js';
import { VEIL_GLSL, veilUniforms } from '../clothes/veil.js';
import { createWardrobe } from '../clothes/wear.js';
import { createFitMap } from '../clothes/fit-map.js';
import { callAhead } from '../clothes/hire.js';
import { helpersFor } from '../clothes/room.js';
import { createHeadwear, FUR_COVER, headwearUniforms } from '../headwear/headwear.js';
import { createFootwear, FOOT_COVER, footwearUniforms } from '../footwear/footwear.js';

const TW = 2304, KEY = new THREE.Color(1.0, 0.955, 0.89), SKY = new THREE.Color(0.70, 0.735, 0.78), LOW = new THREE.Color(0.40, 0.385, 0.375);

const COMMON = FIT_GLSL + LOOK_GLSL + TOUCH_GLSL + LID_GLSL + /* glsl */`
uniform float uMid; // 숨 쉴 때 부푸는 가운데 높이
uniform float uLick, uWalk; uniform vec4 uAhead, uUnder, uBehind; // 핥으려고 숙인 정도, 걷는 정도, 걸을 때 다리마다 옷 모양 셋을 섞는 몫(clothes/wear.js)
uniform float uBreath; uniform vec3 uSun, uKey, uSky, uLow; uniform mat4 uSunMat; uniform highp sampler2D uShade; uniform float uExposure;
// 뼈마다 세 칸, 첫 줄은 지금 자세, 둘째 줄은 조금 늦은 자세
uniform highp sampler2D uBones;
vec4 boneRow(ivec3 i, int k, int y, vec3 w) { return texelFetch(uBones, ivec2(i.x + k, y), 0) * w.x + texelFetch(uBones, ivec2(i.y + k, y), 0) * w.y + texelFetch(uBones, ivec2(i.z + k, y), 0) * w.z; }
mat3x4 boneAt(int y, vec3 id, vec3 w) { ivec3 i = ivec3(id + .5) * 3; return mat3x4(boneRow(i, 0, y, w), boneRow(i, 1, y, w), boneRow(i, 2, y, w)); }
// 작은 옷에 눌려 들어가거나 가장자리 밖으로 밀려 나온 거리. press는 -1~1이고 0.024 = clothes/squeeze.js의 PRESS
vec3 pressed(vec3 nor, float press) { return press == 0. ? vec3(0.) : normalize(nor) * press * .024 * uFit.w; }
#define NOW(id, w) boneAt(0, id, w)
#define LATE(id, w) boneAt(1, id, w)
vec3 puff(vec3 p, vec3 o, float b) { return p + vec3(o.x, o.y - uMid, 0.) * vec3(1., .75, 0.) * b * uBreath; }
float lit(vec3 p, vec2 j) { vec4 s = uSunMat * vec4(p, 1.); vec3 q = s.xyz * .5 + .5; float d = texture2D(uShade, q.xy + j).r; return 1. - smoothstep(.0, .012, q.z - d); }
vec3 tone(vec3 c) {   // Neutral 톤매핑 + sRGB
  c *= uExposure; float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); const float s = .8 - .04;
  if (p >= s) { float d = 1. - s, n = 1. - d * d / (p + d - s); c *= n / p; float g = 1. - 1. / (.15 * (p - n) + 1.); c = mix(c, vec3(n), g); }
  c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}
vec3 shade(vec3 alb, vec3 N, vec3 V, float ao, float sun) {
  float h = N.y * .5 + .5, wrap = clamp((dot(N, uSun) + .42) / 1.42, 0., 1.); vec3 a = pow(vec3(ao), 1. - alb * .45);   // 흰 털은 빛이 서로 튕겨 그늘이 덜 어둡다
  return alb * (mix(uLow, uSky, h) * a + uKey * wrap * wrap * sun);
}`;

const FUR_VERT = VEIL_GLSL + FUR_COVER + FOOT_COVER + /* glsl */`
in vec4 aRoot, aCol, aBone, aWgt, aNor, aHide, aMove, aWas; in vec2 aLong; in float aPress; uniform float uTurn; uniform highp usampler2D uWas;   // 뒤의 셋과 aWas(빛 방향)·aLong(길이, 굵기) = 컷이 바뀔 때 앞 모습에서 이어지게 한다(groom/salon.js)
   // aHide(clothes/hair.js) = 옷에 잘리는 정도(1이면 안 보인다), 옷 위에 눕힌 털인지(모양이 이미 정해져 곱슬을 펴지 않는다), 옷 가장자리의 그늘, 옷 밑에서 자란 털이 어디까지 옷 밑인지
uniform highp usampler2D uPts; uniform vec3 uLo, uSize; uniform float uFacing, uReach, uTime, uWide, uTongue, uPixel, uThin; out vec3 vC;
// aMove(clothes/hair-moves.js) = 핥을 때, 걷는 다리가 앞으로 갔을 때, 몸 밑을 지날 때, 뒤로 갔을 때 잘리는 정도(0~255). 더 잘릴 때는 먼저, 다시 나올 때는 나중에 바뀐다
float toward(float from, float to, float t) { return mix(from, to, clamp(to > from ? t * 1.6 : t * 1.6 - .6, 0., 1.)); }
float hidden() { float h = aHide.x; if (uLick > 0.) h = toward(h, aMove.x / 255., uLick); return uWalk > 0. ? toward(h, max(max(aMove.y, aMove.z), aMove.w) / 255., uWalk) : h; }   // 걷는 동안은 더 잘리는 쪽에 머물러, 걸음마다 털이 들락거리지 않는다
float under(float t) { float to = (aHide.w * 255. - 8.) / 196.; return aHide.w == 0. ? 0. : to > 1.1 ? 1. : 1. - smoothstep(to, to + .15, t); }   // 털의 t(0 = 뿌리, 1 = 끝) 자리가 옷 밑인지
float turned = 1., was = 1.;   // 이 털이 새 모습으로 바뀐 정도, 바뀌기 전 길이가 지금의 몇 배인지
vec3 read(highp usampler2D shapes, int k, out float ao) { uint v = texelFetch(shapes, ivec2(k % ${TW}, k / ${TW}), 0).r; ao = float(v >> 27) / 31.; return vec3(v & 511u, (v >> 9) & 511u, (v >> 18) & 511u) / 255. - 1.; }
vec3 raw(int i, float e, out float ao) { int k = gl_InstanceID * K + i; vec3 d = read(uPts, k, ao) * e; if (turned < 1.) { float x; d = mix(read(uWas, k, x) * e * was, d, turned); ao = mix(x, ao, turned); } return d; }
// 흔들리는 꼬리털이 옷을 뚫지 않고 등에 얹히게 한다(clothes/back.js). uBack = 옷을 입은 등을 어림한 통의 마디, w = 반지름(0이면 안 입었다)
uniform vec4 uBack[5];
vec3 rested(vec3 p, float up) {
  for (int i = 0; i < 4; i++) {
    vec3 a = uBack[i].xyz, d = uBack[i + 1].xyz - a, q = p - a; float t = dot(q, d) / dot(d, d); if ((i == 0 && t < 0.) || (i == 3 && t > 1.)) continue;
    float on = i == 0 ? smoothstep(0., .2, t) : 1.; t = clamp(t, 0., 1.); q -= d * t; float far = mix(uBack[i].w, uBack[i + 1].w, t) + up, l = length(q); if (l < far) p += q / max(l, 1e-5) * (far - l) * on;
  }
  return p;
}
vec3 lay;   // 곱슬을 다 폈을 때 털끝의 자리
vec3 pt(int i, float e, out float ao) { vec3 d = raw(i, e, ao);
#ifdef LOOK
  if (uCurl < 1. && aHide.y < .5) { float t = float(i) / float(K - 1); d = mix(lay * t * mix(1.12, 1., t), d, uCurl); }
#endif
  return d; }
void main() {
  vec3 w = vec3(aWgt.xy, max(0., 1. - aWgt.x - aWgt.y)), at = aRoot.xyz * uSize + uLo;
#ifdef LOOK
  float ear = earPart(at, aBone.xyz, w), sprout = uFurLong * earHair(at, ear), open = earOpen(at, ear); mat3 turn; vec3 bent = earShape(at, ear, turn);
#else
  float sprout = 1., open = 0.; mat3 turn = mat3(1.); vec3 bent = at;   // 기본 강아지는 귀와 색을 바꾸는 계산이 필요 없다
#endif
  float wide = aCol.w; vec4 nor = aNor; if (uTurn < 1.) { turned = smoothstep(0., 1., uTurn * 1.7 - .5 * smoothstep(.3, -.3, at.z) - .2 * fract(float(gl_InstanceID) * .618)); was = aLong.x / max(aRoot.w, 1e-5); wide = mix(aLong.y, wide, turned); nor = mix(aWas, nor, turned); }   // 머리에서 꼬리 쪽으로 차례로 바뀐다
  vec3 root = lidded(fitPos(bent) + pressed(nor.xyz, aPress)); mat3x4 A = NOW(aBone.xyz, w); if (uFacing > -1. && dot(w, step(float(TAIL) - .5, aBone.xyz) * step(aBone.xyz, vec3(float(TAIL) + 3.5))) < .3 && dot(normalize(vec4(turn * nor.xyz, 0.) * A), normalize(cameraPosition - vec4(root, 1.) * A)) < uFacing) { gl_Position = vec4(2., 2., 2., 1.); return; }   // 몸 반대쪽에 나서 안 보이는 털은 셈하지 않는다(skipBack). 늘어진 꼬리털은 반대쪽에서 나도 보인다
  float hide = hidden(), u = position.y * (1. - hide), t = u / float(K - 1), e = aRoot.w * uReach * uFit.w * sprout, ao, x; int i = int(u + .001); float f = max(u - float(i), 0.);   // 잘린 털은 남은 길이에 점을 다시 나눠 놓는다
#ifdef LOOK
  if (uCurl < 1.) { vec3 tip = raw(K - 1, e, x), n = normalize(nor.xyz), g = flow(at, ear); g = normalize(g - n * dot(g, n) + 1e-5); lay = normalize(normalize(tip + 1e-6) * .45 + g * .75 + n * .28) * length(tip) * 1.15; }
#endif
  vec3 a = pt(i, e, ao), b = pt(min(i + 1, K - 1), e, x), z = pt(max(i - 1, 0), e, x); e *= mix(was, 1., turned);
  vec3 d = turn * mix(a, b, f), d1 = turn * b, d0 = turn * mix(z, a, f);
  vec4 q = vec4(puff(root + d, root, aWgt.z), 1.); vec3 p = q * A; float droop = aBone.w / 255.;
#ifndef LIGHT
  p = mix(p, q * LATE(aBone.xyz, w), t * t * mix(.25, .95, smoothstep(.012, .07, e / uFit.w)));                                          // 긴 털 끝은 늦게 따라온다
#endif
  p += (vec3(0., -1., 0.) - vec4(0., -1., 0., 0.) * A) * e * t * t * mix(.05, .62, droop);   // 몸이 기울면 털은 아래로 처진다
  float ph = uTime * 1.4 + root.x * 21. + root.z * 17.; p += vec3(sin(ph), 0., cos(ph * .83)) * e * t * t * .022;
  p = mix(p, vec4(root, 1.) * A, step(.5, aWgt.w) * uTongue * .75);                          // 혀가 나오는 길의 털은 비켜 준다
  float dark = 0.; vec3 slope = vec3(0.); if (uHeld > 0.) { vec3 r = vec4(root, 1.) * A; p = r + brushed(r, p - r, dark, slope); p = mix(p, sunk(p), offTongue(r)); }   // 손이 닿은 자리의 털은 눌리고 쓸린다(feel.js). 털끝은 그 밑의 살만큼 들어가야 살에 묻히지 않는다
  p.y = max(p.y, .0006 + .0006 * t);
  p = covered(p, root, aBone.xyz, w);   // 모자 안쪽에 머문다(headwear/headwear.js)
  bool gone; p = shod(p, root, aBone.xyz, w, fract(float(gl_InstanceID) * .618), gone);   // 신발 속의 털은 그리지 않는다(footwear/footwear.js)
  float onTail = dot(w, step(float(TAIL) - .5, aBone.xyz) * step(aBone.xyz, vec3(float(TAIL) + 3.5))); if (uBack[0].w > 0. && onTail > .3) p = rested(p, fract(float(gl_InstanceID) * .618) * .003 * uFit.w * t);
  vec3 T = normalize(vec4(d1 - d0, 0.) * A + 1e-7), N = normalize(normalize(vec4(turn * nor.xyz, 0.) * A) + slope), V = normalize(cameraPosition - p), S = normalize(cross(T, V) + 1e-6);
  float dist = length(cameraPosition - p), thin = position.y / float(K - 1), hw = wide * .001 * uFit.w * uWide * (1. - .78 * thin * thin) * .5; hw = max(hw, uPixel * dist * .34 * (1. - .6 * thin));   // 잘린 털도 끝으로 갈수록 가늘다
  float rnd = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453); vec2 j = (vec2(rnd, fract(rnd * 57.3 + t * 3.7)) - .5) * .022;

#ifdef LIGHT
  float sh = .86;
#else
  float sh = lit(p + N * .010 + uSun * .004, j);
#endif
  float sun = mix(clamp(nor.w * 1.25, 0., 1.), .8, open) * mix(.35, 1., t) * sh; ao = mix(ao, .85, open) * (1. - aHide.z * .42 * (1. - .7 * t));
  float airy = max(uThin, uShorn * (1. - smoothstep(.008, .022, e / uFit.w))); ao = mix(ao, 1., airy * .6) * (1. - .30 * dark); float depth = mix(mix(.62, 1., airy), 1., smoothstep(0., .75, t));   /* 짧게 깎은 털은 뿌리까지 빛이 든다 */ vec3 alb = aCol.rgb * aCol.rgb;
#ifdef LOOK
  alb = tint(alb, at, ear);
#endif
  alb *= mix(mix(vec3(.80, .73, .68), vec3(1.), airy), vec3(1.), smoothstep(0., .6, t));
  vec3 c = shade(alb, N, V, ao * depth, sun); float th = dot(T, normalize(uSun + V)); c += uKey * pow(max(0., 1. - th * th), 18.) * .05 * sun;
  c += alb * uSky * pow(1. - abs(dot(N, V)), 3.) * .20 * ao;                                // 가장자리로 비치는 빛
  vC = tone(c); gl_Position = projectionMatrix * viewMatrix * vec4(p + S * position.x * hw * 2., 1.); if (hide > .98 || gone) gl_Position = vec4(2., 2., 2., 1.);
  float covered = under(t) * (aHide.x > .99 ? 1. - uLick : 1.); if (covered > 0.) { vec4 back = projectionMatrix * viewMatrix * vec4(p - V * covered * .014 * uFit.w, 1.); gl_Position.z = back.z / back.w * gl_Position.w; }   // 움직일 때 옷 앞으로 나오지 않게 뒤로 물린다. 서 있을 때는 옷에 다 가렸다가 고개를 숙이면 드러나는 털은 물리지 않는다(살 뒤로 숨어 맨살이 보인다)
  if (uVeiled > 0.) {   // 옷 밑에서 자란 털은 옷 앞에 보이지 않는다. 옷 밖에서 자란 가장자리의 털은 움직여서 뿌리가 옷 밑으로 들어갔을 때만 그렇다. 쓴 모자 둘레의 얼굴 털은 옷을 만들 때 잘라 두었으므로(clothes/face-hair.js) 여기서 가리지 않는다. 장면마다 가리면 지직거린다
    bool below = aHide.w > 0. && aHide.z == 0.;
    if (!below && onTail < .3 && aHide.w + aHide.z > 0.) below = veilGap(projectionMatrix * viewMatrix * vec4(vec4(root, 1.) * A, 1.)) < 0.;
    if (below) gl_Position.z = max(gl_Position.z, veiled(gl_Position));
  }
}`;
const FLAT = `in vec3 vC; out vec4 o; void main() { o = vec4(vC, 1.); }`;
const SKIN_VERT = VEIL_GLSL + FOOT_COVER + /* glsl */`
in vec4 aNor, aCol, aBone, aWgt, aPress; in float aUnder; out vec3 vC, vN, vP; out float vAo, vUnder;   // aUnder = 옷에 덮인 살(1 = 가장자리 가까이, 2 = 깊이)
void main() { vec3 w = vec3(aWgt.xy, max(0., 1. - aWgt.x - aWgt.y)); mat3x4 A = NOW(aBone.xyz, w); float ear = earPart(position, aBone.xyz, w); mat3 turn; vec3 q = lidded(fitPos(earShape(position, ear, turn)) + pressed(aNor.xyz, aPress.x)), p = sunk(vec4(puff(q, q, aWgt.z), 1.) * A); float open = earOpen(position, ear); vC = aCol.rgb * aCol.rgb; vC = mix(vC, tint(uPale.a > 0. ? vC : vec3(.62), position, ear), max(step(.01, aWgt.w), open) * .85 * uTint[0].a); vC = mix(vC, vC * .6 + vec3(.30, .19, .16), open * uTint[0].a * .5); vAo = mix(aCol.w, 1., open) * (1. - .6 * min(1., length(aPress.yzw) * 2.)); vec4 shoe = shoeOf(aBone.xyz, w); vUnder = shoe.w > 0. && q.y < shoeTop(shoe, q.z) - .1 * shoe.w ? 2. : aUnder; vN = vec4(turn * (normalize(aNor.xyz) - aPress.yzw * 2.), 0.) * A; vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  if (aUnder > 0.) { vAo *= mix(.6, 1., uLick); vec4 back = projectionMatrix * viewMatrix * vec4(p + normalize(p - cameraPosition) * .02 * uFit.w, 1.); gl_Position.z = max(back.z / back.w * gl_Position.w, veiled(gl_Position)); } }`;
const SKIN_FRAG = /* glsl */`
in vec3 vC, vN, vP; in float vAo, vUnder; uniform float uShorn, uEven; out vec4 o;   // uShorn = 털을 다듬어 살이 빛을 받는지(groom/salon.js), uEven = 털에 그림자를 안 그리는 단계(LIGHT)면 1. 살에만 그림자가 지면 털 사이가 거뭇하다
void main() { if (vUnder > 1.5) discard; vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float s = lit(vP + N * .012, vec2(0.)); vec3 c = shade(vC, N, V, vAo * mix(.8, .95, uShorn), mix(s, .86, uShorn * uEven) * mix(.55, .85, uShorn) * vAo); o = vec4(tone(c), 1.); }`;
const CAST_VERT = /* glsl */`
in vec4 aNor, aCol, aBone, aWgt;
void main() { vec3 w = vec3(aWgt.xy, max(0., 1. - aWgt.x - aWgt.y)); mat3x4 A = NOW(aBone.xyz, w); float ear = earPart(position, aBone.xyz, w); mat3 turn; vec3 q = fitPos(earShape(position, ear, turn)), p = vec4(puff(q, q, aWgt.z) + turn * aNor.xyz * aWgt.w * .05 * .72 * uFit.w * uFurLong * earHair(position, ear), 1.) * A; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
const GROUND_FRAG = /* glsl */`
in vec3 vP; out vec4 o; uniform vec3 uPaw[4]; uniform vec3 uBody; uniform float uTravel, uMove, uBig, uUp; uniform vec3 uDisc; in vec3 vL;
float r(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  if (length(vP.xz - uDisc.xy) > uDisc.z) discard;   // 받침 밖에는 그림자를 그리지 않는다
  float s = 0., a = r(gl_FragCoord.xy) * 6.283; for (int i = 0; i < 20; i++) { float k = (float(i) + .5) / 20., g = a + float(i) * 2.4; vec4 q = uSunMat * vec4(vP, 1.); vec3 u = q.xyz * .5 + .5; s += step(texture(uShade, u.xy + vec2(cos(g), sin(g)) * sqrt(k) * .020).r + .002, u.z); } s /= 20.;
  float c = 0.; for (int i = 0; i < 4; i++) { vec2 d = (vL.xz - uPaw[i].xz) / uFit.w - vec2(0., .006); c = max(c, exp(-dot(d, d) / .00055) * exp(-max(0., uPaw[i].y / uFit.w - .022) / .012)); }
  vec2 b = (vL.xz - uBody.xz) / (vec2(.085, .20) * uFit.w); float body = exp(-dot(b, b) * 1.1) * .30 * exp(-uUp * 9.), far = 1. - smoothstep(.32, .62, length(vL.xz) / uBig);
  float k = 1. - (1. - s * .30 * far) * (1. - c * .55) * (1. - body);
  vec2 g = vec2(vL.x, vL.z + uTravel) / .11; g.x += .5 * mod(floor(g.y), 2.); float dt = length(fract(g) - .5) * .11, w = fwidth(dt); float dots = (1. - smoothstep(.0034 - w, .0034 + w, dt)) * uMove * (1. - smoothstep(.22, .60, length(vL.xz) / uBig)) * .20;
  o = vec4(vec3(.055, .075, .095), max(k, dots));
}`;

function eyeMaterial() { return new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.0 }); }

// 혀: 평소에는 입안에 숨어 있다가 out(0~1)만큼 나온다. 턱에 붙어 있다.
const GAPE = 7 * Math.PI / 180; // 헥헥거릴 때 턱이 벌어지는 각도
const BIN = 0.003; // 바닥의 높이를 재는 간격(혀의 배율을 곱하기 전, m)
class Tongue {
  constructor() {
    this.size = 1; this.floor = []; this.nearer = { value: 0 }; this.from = [0, 0.2836, 0.238];                                      // 머리 크기에 맞춘 배율, 혀가 시작하는 자리
    this.nu = 30; this.nv = 20; const n = this.nu * this.nv, ix = [], col = new Float32Array(n * 3); this.pos = new Float32Array(n * 3);
    for (let i = 0; i < this.nu - 1; i++) for (let j = 0; j < this.nv; j++) { const k = (j + 1) % this.nv, a = i * this.nv; ix.push(a + j, a + this.nv + j, a + k, a + k, a + this.nv + j, a + this.nv + k); }
    for (let i = 0; i < this.nu; i++) for (let j = 0; j < this.nv; j++) { const x = Math.cos(j / this.nv * 6.2832), g = 1 - 0.38 * Math.exp(-((x / 0.13) ** 2)), u = i / (this.nu - 1), d = g * (0.62 + 0.38 * Math.min(1, u * 1.6)); col.set([0.44 * d, 0.085 * d, 0.125 * d], (i * this.nv + j) * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25, side: THREE.DoubleSide, envMapIntensity: 0.55 })); this.mesh.frustumCulled = false;
    // 바닥에 스칠 만큼 가까운 곳에서는 혀가 앞에 보이게, 화면의 자리는 그대로 두고 깊이만 조금 당긴다
    this.mesh.material.onBeforeCompile = (shader) => { shader.uniforms.uNearer = this.nearer; shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNearer;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 near = projectionMatrix * vec4(mvPosition.xyz * (1. - uNearer / length(mvPosition.xyz)), 1.); gl_Position.z = near.z / near.w * gl_Position.w; }'); };
  }
  /**
   * 아래턱 안쪽 바닥이 얇은 혀를 뚫고 올라와 검은 점으로 보이지 않게, 혀가 얹힐 높이를 잰다. 견종과 사진마다 바닥의 모양이 다르다.
   * 혀뿌리에서 입술까지 바닥의 가장 높은 곳들을 잇는 팽팽한 선이라, 혀가 울퉁불퉁해지지 않는다.
   * floor = 치수를 맞춘 아래턱의 점들과 턱을 따라가는 정도, hinge = 턱이 도는 자리
   */
  seat(floor, hinge) {
    this.nearer.value = 0.0025 * this.size; const high = [], g = this.size, c = Math.cos(GAPE), s = Math.sin(GAPE);
    for (const [[x, y0, z0], w] of floor) {
      // 턱뿌리의 살은 턱을 다 따라가지 않아, 입을 벌리면 혀에서 보기에 그만큼 솟는다
      const hy = y0 - hinge[1], hz = z0 - hinge[2], y = y0 + (1 - w) * (hy * c + hz * s - hy), z = z0 + (1 - w) * (hz * c - hy * s - hz), dy = (y - this.from[1]) / g, dz = (z - this.from[2]) / g, along = dz * 0.98 - dy * 0.20, up = dy * 0.98 + dz * 0.20, k = Math.floor(along / BIN), u = along / 0.065, side = Math.abs(x - this.from[0]) / g / (0.0090 + 0.0058 * Math.min(1, u * 1.4));
      if (k < 0 || k > 21 || side > 1 || up > 0.012 || up < -0.006) continue;
      const top = 0.0024 * (1 - 0.45 * u) * Math.sqrt(1 - side * side) + 0.0022 * side * side * (1 - 0.4 * u) - 0.0010 * Math.max(0, 1 - side / 0.31);
      high[k] = Math.max(high[k] ?? -1, up + 0.0010 - top);
    }
    const line = []; high.forEach((h, k) => { const slope = ([a, b], [c, d]) => (d - b) / (c - a); while (line.length > 1 && slope(line.at(-2), line.at(-1)) <= slope(line.at(-1), [k, h])) line.pop(); line.push([k, h]); });
    this.floor = line;
  }
  /** 혀뿌리에서 along만큼 나간 곳의 바닥 높이. 입술을 넘으면 null */
  under(along) {
    const { floor } = this, k = along / BIN - 0.5; if (!floor.length || k > floor.at(-1)[0]) return null;
    const i = floor.findIndex(([at]) => at >= k); if (i < 1) return floor[Math.max(0, i)][1];
    const [[a, b], [c, d]] = [floor[i - 1], floor[i]]; return b + (d - b) * (k - a) / (c - a);
  }
  // m: 턱의 지금 위치(3x4). 바닥에 닿으면 바닥을 따라 눕고, 거둘 때는 코 쪽으로 말아 올린다
  set(out, c, m) {
    this.mesh.visible = out > 0.03; if (!this.mesh.visible) return; const { nu, nv, pos } = this, ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const at = (x, y, z, w) => [0, 4, 8].map(o => m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3] * w), g0 = this.size, P = at(...this.from, 1), X = at(1, 0, 0, 0), F = at(0, -0.20, 0.98, 0), U = [F[1] * X[2] - F[2] * X[1], F[2] * X[0] - F[0] * X[2], F[0] * X[1] - F[1] * X[0]];
    const scoop = ease(0.30, 0.72, c), bend = 0.30 - 1.75 * scoop, L = (0.030 + 0.050 * out) * g0, du = L / (nu - 1), p = [...P], rings = []; let th = 0, lift = 0;
    for (let i = 0; i < nu; i++) {
      const u = i / (nu - 1), cap = Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.60) / 0.40) ** 2)), w = g0 * (0.0090 + 0.0058 * Math.min(1, u * 1.4)) * Math.max(cap, 0.02), h = g0 * 0.0024 * (1 - 0.45 * u) * Math.max(cap, 0.25), cs = Math.cos(th), sn = Math.sin(th);
      const off = p.map((v, k) => (v - P[k]) / g0), dot = a => off[0] * a[0] + off[1] * a[1] + off[2] * a[2], under = this.under(dot(F)); if (under !== null) lift = Math.max(0, under - dot(U));
      const d = [0, 1, 2].map(k => F[k] * cs - U[k] * sn), n = [0, 1, 2].map(k => U[k] * cs + F[k] * sn);
      if (p[1] < 0.012 * g0 && d[1] < 0) { const k = Math.min(1, Math.max(0, (p[1] / g0 - 0.0026) / 0.0094)), flat = [X[2] * -1, 0, X[0]], q = Math.hypot(flat[0], flat[2]) || 1; d[0] = d[0] * k + flat[0] / q * (1 - k); d[2] = d[2] * k + flat[2] / q * (1 - k); d[1] *= k; const s = Math.hypot(...d); for (let e = 0; e < 3; e++) d[e] /= s; n[0] = d[1] * X[2] - d[2] * X[1]; n[1] = d[2] * X[0] - d[0] * X[2]; n[2] = d[0] * X[1] - d[1] * X[0]; }
      rings.push({ at: [...p], n, u, w, h, lift });
      for (let e = 0; e < 3; e++) p[e] += d[e] * du; if (u > 0.38) th += bend / (nu * 0.62);
    }
    // 바닥에서 꺾이는 곳이 각지면 그 줄만 하얗게 번들거린다. 부드럽게 잇고, 그러느라 낮아진 만큼 통째로 올린다
    const soft = rings.map(({ lift }) => lift); for (let pass = 0; pass < 3; pass++) soft.splice(0, nu, ...soft.map((_, i) => { let sum = 0; for (let k = -3; k <= 3; k++) sum += soft[Math.min(nu - 1, Math.max(0, i + k))]; return sum / 7; }));
    const spare = Math.max(0, ...rings.map(({ lift }, i) => lift - soft[i] - 0.0015));
    rings.forEach(({ at, n, u, w, h }, i) => {
      const lift = soft[i];
      for (let j = 0; j < nv; j++) { const g = j / nv * 6.2832, x = Math.cos(g), v = Math.sin(g) * h + g0 * 0.0022 * x * x * (1 - 0.4 * u) - (Math.sin(g) > 0 ? g0 * 0.0010 * Math.exp(-((x / 0.12) ** 2)) : 0), o = (i * nv + j) * 3; for (let e = 0; e < 3; e++) pos[o + e] = at[e] + U[e] * (lift + spare) * g0 + X[e] * x * w + n[e] * v; pos[o + 1] = Math.max(pos[o + 1], 0.0005); }
    });
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
  }
}

// 털을 그리는 단계. 뒤로 갈수록 곱고 무겁다. points = 올마다 이을 점(0~8 가운데), light = 털끼리의 그림자와 늦게 따라오기를 뺀 것
// 올을 먼저 다 늘리고 그림자를 나중에 켠다. 그림자를 켠 7만 올보다 그림자를 뺀 14만 올이 더 풍성해 보인다
// 4만·7만 올은 갤럭시·아이폰·맥·윈도우 9대에서 쟀다. 10만 올부터 29만 올까지는 아직 실제 기기에서 재지 않았다
const SPARE = [0, 4, 8], MORE = 4 / 3;   // 작게 보일 때(setSmall): 한 올의 점을 줄이고 그만큼 털을 더 그린다. 셈은 줄고, 털이 다 있을 때의 모습에 더 가깝다
const FEW = [0, 2, 4, 6, 8], SOME = [0, 2, 3, 5, 6, 8], ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const LEVELS = [
  { strands: 40000, points: FEW, light: true },
  { strands: 70000, points: SOME, light: true },
  { strands: 100000, points: SOME, light: true },
  { strands: 140000, points: SOME, light: true },
  { strands: 200000, points: SOME, light: true },
  { strands: 290000, points: SOME, light: true },
  { strands: 420000, points: SOME, light: true },
  { strands: 420000, points: SOME, light: false },
  { strands: 420000, points: ALL, light: false },
];

/** 단계 level에서 그릴 수 있는 털 수. isSmall = 화면에서 작게 보이는지(setSmall) */
export const mostStrands = (level, isSmall = false) => LEVELS[level].strands * (isSmall && LEVELS[level].points === FEW ? MORE : 1);

/** 밀린 장면을 그리게 잠깐 비켜 준다. 이미 돌아가는 화면에 강아지를 더할 때 준비하는 일을 나눠서 한다 */
export const breathe = () => new Promise(done => setTimeout(done));

/**
 * @param dresses 옷을 갈아입어 볼 강아지인지. 아니면 옷 만드는 일꾼을 입힐 때만 부른다
 * @param isFriend 여러 마리가 함께 나오는 화면의 다른 강아지인지
 */
export async function loadDog(renderer, base, signal, level = 0, dresses = true, isFriend = false) {
  if (dresses) callAhead(1 + helpersFor(window.matchMedia('(pointer: coarse)').matches));
  const { meta, a } = await readDog(base, signal), NB = meta.bones.length, K = meta.K, group = new THREE.Group(), breed = breedOf(meta), native = !meta.breed || meta.breed.native === true, motion = motionOf({ meta, a }, breed), sun = new THREE.Vector3(...meta.sun);
  if (isFriend) { await breathe(); lineUp(a); }   // 미리 만들어 둔 옷(clothes/shelf.js)은 파일의 차례대로 털을 세므로, 옷을 갈아입어 보는 강아지는 바꾸지 않는다
  if (!dresses) await breathe();
  // 강아지마다 다른 값은 여기에 넣지 않는다. 넣으면 셰이더를 강아지마다 새로 만들어서, 들판에 친구가 올 때마다 화면이 멈춘다
  const defines = { NB3: NB * 3, K, EAR_L: motion.names.indexOf('earL'), EAR_R: motion.names.indexOf('earR'), TAIL: motion.names.indexOf('tail0'), HEAD: motion.names.indexOf('head'), NECK: motion.names.indexOf('neck2'), NAPE: motion.names.indexOf('neck1'), JAW: motion.names.indexOf('jaw'), FORE_L: motion.names.indexOf('foreL'), FORE_R: motion.names.indexOf('foreR'), SHIN_L: motion.names.indexOf('shinL'), SHIN_R: motion.names.indexOf('shinR') }, G = THREE.GLSL3;
  const cam = new THREE.OrthographicCamera(-0.42, 0.42, 0.42, -0.42, 0.1, 1.9); cam.position.set(0, 0.17, 0).addScaledVector(sun, 1); cam.lookAt(0, 0.17, 0); cam.updateMatrixWorld(true);
  const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType), magFilter: THREE.LinearFilter }); rt.depthTexture.magFilter = rt.depthTexture.minFilter = THREE.NearestFilter;
  const poses = new Float32Array(NB * 3 * 2 * 4), boneTexture = new THREE.DataTexture(poses, NB * 3, 2, THREE.RGBAFormat, THREE.FloatType); boneTexture.needsUpdate = true;
  const U = { ...lookUniforms(), ...salonUniforms(), uCoatRef: { value: breed.coatRef }, uReach: { value: breed.reach }, uEarUp: { value: breed.earUp ? 1 : 0 }, uFacing: { value: -1 }, uFit: { value: new THREE.Vector4(1, 1, 0, 1) }, uFit2: { value: new THREE.Vector4(1, 1, 1, 1) }, uBelly: { value: 1 }, uRise: { value: new THREE.Vector2() }, uMid: { value: 0.228 }, uBig: { value: 1 }, uBones: { value: boneTexture }, uBreath: { value: 0 }, uSun: { value: sun }, uKey: { value: KEY }, uSky: { value: SKY }, uLow: { value: LOW }, uSunMat: { value: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse) }, uShade: { value: rt.depthTexture }, uExposure: { value: 1.0 },
    uLo: { value: new THREE.Vector3(...meta.lo) }, uSize: { value: new THREE.Vector3(...meta.size) }, uTime: { value: 0 }, uWide: { value: 1 }, uTongue: { value: 0 }, uThin: { value: 0 }, ...touchUniforms(), ...lidUniforms(), ...clothUniforms(), ...veilUniforms(), ...headwearUniforms(), ...footwearUniforms(), uBack: backUniform(), uPixel: { value: 0.001 }, uPts: { value: null }, uPaw: { value: motion.paws }, uBody: { value: new THREE.Vector3() }, uTravel: { value: 0 }, uMove: { value: 0 }, uUp: { value: 0 }, uDisc: { value: new THREE.Vector3(0, 0, 1) } };
  const mat = (v, f, o = {}) => new THREE.ShaderMaterial({ glslVersion: G, defines, uniforms: U, vertexShader: COMMON + v, fragmentShader: COMMON + f, ...o });

  // 피부
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(a.sPos, 3)); sg.setIndex(new THREE.BufferAttribute(a.sIdx, 1));
  sg.setAttribute('aNor', new THREE.BufferAttribute(a.sNor, 4, true)); sg.setAttribute('aCol', new THREE.BufferAttribute(a.sCol, 4, true)); sg.setAttribute('aBone', new THREE.BufferAttribute(a.sBone, 4, false)); sg.setAttribute('aWgt', new THREE.BufferAttribute(a.sWgt, 4, true));
  const skin = new THREE.Mesh(sg, mat(SKIN_VERT, SKIN_FRAG, { side: THREE.DoubleSide })), cast = new THREE.Mesh(sg, mat(CAST_VERT, 'out vec4 o; void main() { o = vec4(1.); }', { side: THREE.DoubleSide, uniforms: { ...U, uShade: { value: null } } })); skin.frustumCulled = cast.frustumCulled = false;
  const caster = new THREE.Scene(); caster.add(cast); group.add(skin); let rough = null;   // rough = 작게 보일 때 쓰는 성긴 살

  // 털: 처음 받은 만큼으로 시작하고, 더 받으면 이어 붙인다
  const fur = { ...Object.fromEntries(['root', 'col', 'bone', 'wgt', 'nor', 'pts'].map(k => [k, a[k]])), n: meta.strands };
  const fg = new THREE.InstancedBufferGeometry(), strip = points => { const v = [], ix = []; points.forEach((p, i) => { v.push(-0.5, p, 0, 0.5, p, 0); if (i < points.length - 1) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }); fg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); fg.setIndex(ix); };
  let looks = false; const mats = {};   // looks = 사진에서 읽은 특징이 있을 때만 귀와 색을 바꾸는 계산을 켠다
  const furMat = (n = level) => { const light = LEVELS[n].light, key = `${light}${looks}`; return mats[key] ??= mat(FUR_VERT, FLAT, { side: THREE.DoubleSide, defines: { ...defines, ...(light ? { LIGHT: 1 } : {}), ...(looks ? { LOOK: 1 } : {}) } }); };
  strip(LEVELS[level].points);
  const hair = new THREE.Mesh(fg, furMat()); hair.frustumCulled = false; group.add(hair);
  // 연습용 털: 이미 있는 털을 같은 자리에 겹쳐 그려, 보이는 모습은 그대로 두고 털이 더 많을 때의 무게만 더한다
  const spare = new THREE.Mesh(fg, hair.material); let extra = 0; spare.frustumCulled = spare.visible = false; group.add(spare);
  spare.onBeforeRender = () => { fg.instanceCount = extra; }; spare.onAfterRender = () => { fg.instanceCount = shown; };
  const attach = (keep = false) => {   // keep = 앞의 털 모양을 그래픽 카드에 남겨 둔다. 컷이 바뀌는 동안 이어 그리고 groom/salon.js가 지운다
    fg.dispose();   // 먼저 올려 둔 털을 그래픽 메모리에서 비운다. 다음에 그릴 때 새로 올라간다
    [['aRoot', 'root', true], ['aCol', 'col', true], ['aBone', 'bone', false], ['aWgt', 'wgt', true], ['aNor', 'nor', true]].forEach(([n, k, norm]) => fg.setAttribute(n, new THREE.InstancedBufferAttribute(k === 'bone' ? fur.bone : fur[k], 4, norm)));
    const h = Math.ceil(fur.n * K / TW), px = new Uint32Array(TW * h); px.set(fur.pts); const t = new THREE.DataTexture(px, TW, h, THREE.RedIntegerFormat, THREE.UnsignedIntType); t.internalFormat = 'R32UI'; t.needsUpdate = true; if (!keep) U.uPts.value?.dispose(); U.uPts.value = t; wardrobe.refur(dresses);
  };
  const wardrobe = createWardrobe({ dog: { meta, reach: breed.reach, skin: { pos: a.sPos, nor: a.sNor, bone: a.sBone, wgt: a.sWgt }, fur }, U, fur: fg, skin: sg, group, caster, mat, pose: { nod: motion.nod, earGather: motion.earGather, mouth: breed.mouth }, isGuest: !dresses, redraw: () => dog.onRedraw() });
  attach();

  // 코·눈·눈꺼풀은 머리에, 혀는 턱에
  const rigid = new THREE.Group(), tongue = new Tongue(), jaw = motion.names.indexOf('jaw') * 12; rigid.matrixAutoUpdate = false; group.add(rigid, tongue.mesh);
  const part = (k, m, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a[k + 'P'], 3)); g.setAttribute('normal', new THREE.BufferAttribute(a[k + 'N'], 3)); if (c) g.setAttribute('color', new THREE.BufferAttribute(a.EyeC, 3)); g.setIndex(new THREE.BufferAttribute(a[k + 'I'], 1)); rigid.add(new THREE.Mesh(g, m)); };
  part('Nose', new THREE.MeshPhysicalMaterial({ color: breed.nose, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.8 })); part('Eye', eyeMaterial(), true); part('EyeRim', new THREE.MeshPhysicalMaterial({ color: '#1a1312', roughness: 0.42, envMapIntensity: 0.6 }));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), mat('out vec3 vP, vL; uniform float uBig; void main() { vL = position * uBig; vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }', GROUND_FRAG, { transparent: true, depthWrite: false })); ground.renderOrder = -1; group.add(ground);

  const jawFloor = []; for (let i = 0; i < a.sPos.length / 3; i++) { const [w1, w2] = a.sWgt.subarray(i * 4), of = [w1, w2, 255 - w1 - w2].reduce((sum, w, k) => sum + (a.sBone[i * 4 + k] === jaw / 12 ? w : 0), 0); if (of > 127) jawFloor.push([[...a.sPos.subarray(i * 3, i * 3 + 3)], of / 255]); }
  const eyeNow = new THREE.Vector3(), lids = createLids({ eyes: rigid.children[1].geometry.attributes.position, rims: rigid.children[2].geometry.attributes.position, uniforms: U });
  const rigidOf = (n, o) => { const i = motion.names.indexOf(n) * 12, m = motion.now; o.matrix.set(m[i], m[i + 1], m[i + 2], m[i + 3], m[i + 4], m[i + 5], m[i + 6], m[i + 7], m[i + 8], m[i + 9], m[i + 10], m[i + 11], 0, 0, 0, 1); o.matrixWorldNeedsUpdate = true; };
  let size = {}, ratios = {}, widen = 1;   // 마지막으로 받은 치수와 비율. 치수와 특징 중 하나만 바꿔도 나머지는 그대로 남는다
  // 치수(cm)와 사진 비율에 맞춰 모양을 바꾼다. 값을 비우면 기본 모형
  // 코(0), 눈(1), 눈꺼풀(2)의 처음 자리. setFit이 a.EyeP를 바꾸므로 눈 자리를 재는 곳에서는 이것을 쓴다
  const rest = rigid.children.slice(0, 3).map(o => o.geometry.attributes.position.array.slice()), MOUTH = breed.mouth;
  const headwear = createHeadwear({ dog: { meta, reach: breed.reach, skin: { pos: a.sPos, idx: a.sIdx, bone: a.sBone, wgt: a.sWgt }, get fur() { return salon.whole; }, eye: rest[1] }, U, group, caster, redraw: () => dog.onRedraw() });   // 모자. 컷을 바꿔도 크기가 그대로이게 자르기 전 털로 잰다
  const footwear = createFootwear({ dog: { meta, skin: { pos: a.sPos, bone: a.sBone, wgt: a.sWgt } }, U, group, caster, redraw: () => dog.onRedraw() });   // 신발
  // 모자는 머리에, 신발은 발에, 옷은 몸에 입힌다. 한 번에 상품 하나만 입어 본다
  let turn = 0;
  async function wear(outfit) {
    const now = ++turn, mine = outfit?.item.headwear ? headwear : outfit?.item.footwear ? footwear : wardrobe;
    if (!await mine.wear(outfit) || now !== turn) return false;   // 그사이 다른 상품을 골랐으면 그것을 벗기지 않는다
    const isDone = (await Promise.all([headwear, footwear, wardrobe].filter(one => one !== mine).map(one => one.wear(null)))).every(Boolean);
    if (rough) dressRough();
    return isDone;
  }
  const tried = new WeakSet();   // 한 번 그려 본 재질
  /**
   * 곧 입힐 상품을 입히지 않고 만들어만 두고, 그릴 준비도 한다. 그러면 갈아입힐 때 화면이 멈추지 않는다
   * @param tryOut (그릴 것, 그림자에 그릴 것인지) => Promise. 안 보이게 한 번 그려 본다(dog-stage.js)
   */
  async function prepare(outfit, camera, scene, tryOut) {
    if (outfit.item.footwear) return;
    const [seen, cast, images = []] = outfit.item.headwear ? await headwear.prepare(outfit, breathe) : await wardrobe.prepare(outfit);
    for (const one of seen) { await renderer.compileAsync(one, camera, scene); await breathe(); }   // 한꺼번에 하면 그동안 화면이 멈춘다
    for (const one of cast) { const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); const ready = renderer.compileAsync(one, cam, caster); renderer.setRenderTarget(old); await ready; await breathe(); }
    const pictures = new Set(images); for (const one of seen) one.traverse(o => { for (const key of ['map', 'bumpMap']) if (o.material?.[key]) pictures.add(o.material[key]); });
    for (const one of pictures) { renderer.initTexture(one); await breathe(); }
    // 셰이더를 준비해 둬도 그래픽 카드는 처음 그릴 때 마저 준비하느라 멈춘다. 가만히 서 있는 동안 하나씩 그려 본다
    for (const [list, isCast] of [[seen, false], [cast, true]]) {
      const looks = []; for (const one of list) one.traverse(o => { if (o.isMesh && !tried.has(o.material)) { tried.add(o.material); looks.push(o); } });
      for (const o of looks) { const copy = new THREE.Mesh(o.geometry, o.material); copy.frustumCulled = false; await tryOut(copy, isCast); }   // 모자는 쓰고 있을 수도 있어서 옮기지 않고 따로 그린다
    }
  }
  /** 그림자에 그릴 것을 한 번 그려 본다. 곧 update가 지우고 다시 그린다 */
  function tryCast(one) {
    const old = renderer.getRenderTarget(); cast.visible = false; caster.add(one); renderer.setRenderTarget(rt); renderer.render(caster, cam); renderer.setRenderTarget(old); caster.remove(one); cast.visible = true;
  }
  function setFit(newSize = {}, newRatios = ratios) {
    size = newSize; ratios = newRatios; const f = fitDog(size, ratios, breed), u = fitUniforms(f), at = p => fitPos(f, p); U.uFit.value.fromArray(u.uFit); U.uFit2.value.fromArray(u.uFit2); U.uBelly.value = u.uBelly; U.uRise.value.fromArray(u.uRise); U.uMid.value = at([0, 0.228, 0])[1];
    dog.cm = f.measured; motion.resize(meta.bones.map(b => ({ ...b, at: at(b.at) })), f.scale, f.legs, at(MOUTH));
    rigid.children.slice(0, 3).forEach((o, i) => { const g = o.geometry.attributes.position, r = rest[i]; for (let k = 0; k < r.length; k += 3) g.array.set(at([r[k], r[k + 1], r[k + 2]]), k); g.needsUpdate = true; }); lids.fit();
    tongue.size = f.scale * f.head * breed.tongueSize; dog.mouth.set(...at(MOUTH)); dog.headSize = f.head; tongue.from = at(breed.tongue); { const [, y0, z0] = tongue.from, [, y1, z1] = at(MOUTH); tongue.reach = Math.min(1.7, Math.max(0.6, ((Math.hypot(y1 - y0, z1 - z0) / tongue.size + 0.030) - 0.030) / 0.050)); } tongue.seat(jawFloor.map(([p, w]) => [at(p), w]), at(meta.bones.find(({ name }) => name === 'jaw').at));
    const big = U.uBig.value = Math.max(0.6, f.scale * Math.max(1, 0.75 + 0.25 * f.legs, 1 + f.stretch * 2)), r = 0.42 * big, mid = 0.17 * big;   // 그림자와 바닥도 크기에 맞춘다
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.far = 1.9 * Math.max(1, big); cam.position.set(motion.at.x, mid, motion.at.z).addScaledVector(sun, Math.max(1, big)); cam.lookAt(motion.at.x, mid, motion.at.z); ground.position.set(motion.at.x, 0, motion.at.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    U.uSunMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); ground.scale.setScalar(big);
    const paw = name => at(meta.bones.find(b => b.name === name).at)[2]; dog.feetZ = (paw('fpawL') + paw('hpawL')) / 2 + 0.009 * f.scale; dog.length = at([0, 0.3, 0.305])[2] - at([0, 0.32, -0.255])[2]; wardrobe.setFit(f); headwear.setFit(f); footwear.setFit(f); fitMap.setFit(f); feel.fit(at, f.scale, U.uFurLong.value); salon.setFit(f); return f;
  }
  const salon = createSalon({ meta, reach: breed.reach, a, fur, eye: rest[1], nose: rest[0], motion }, { U, hair: fg, skin: sg, put: attach, redraw: () => dog.onRedraw() });
  // 특징 값(DogLook)에 맞춰 귀, 털, 비율을 바꾼다. null이면 기본 강아지
  // 3D 파일을 재는 일은 사진 특징을 처음 받을 때 한 번만 한다
  let basis = null, tones;
  const measured = () => basis ??= readBasis({ meta, reach: breed.reach, skin: { pos: a.sPos, idx: a.sIdx }, fur, eye: rest[1] }, breed);
  function setLook(look) { if (isLook(look) && !native) tones ??= readTones(fur.col); const r = applyLook(U, look, native ? null : breed, tones), seen = isLook(look) ? look.ratios : null; looks = isLook(look); hair.material = furMat(); widen = r.widen; motion.earSwing = r.earSwing; dog.setStrands(shown); return setFit(size, Object.values(seen ?? {}).some(Number.isFinite) ? toRatios(seen, measured()) : {}); }
  const feel = createFeel({ motion, skin: { pos: a.sPos, nor: a.sNor, idx: a.sIdx, bone: a.sBone, wgt: a.sWgt }, uniforms: U, covered: i => sg.getAttribute('aUnder')?.getX(i) > 0 });
  const fitMap = createFitMap(U);   // 끼고 남는 부위 표시
  let small = false; const pointsOf = n => small && LEVELS[n].points === FEW ? SPARE : LEVELS[n].points, mostOf = n => Math.min(mostStrands(n, small), fur.n, most);
  let shown = 0, wanted = 0, most = Infinity; const THIN = LEVELS[1].strands / LEVELS.at(-1).strands;   // 이보다 성기면 틈으로 보이는 털뿌리의 그늘을 다 걷는다. 안 걷으면 흰 털이 회색으로 보인다
  const dressRough = () => { for (const name of ['aUnder', 'aPress']) rough.setAttribute(name, sg.getAttribute(name)); };   // 성긴 살도 옷에 덮인 자리를 숨긴다
  const dog = {
    onRedraw() {},   // 옷이 뒤늦게 바뀌어 다시 그려야 할 때 부른다. 멈춘 화면은 바뀐 것이 있을 때만 그린다(dog-stage.js)
    group, motion, breed, skin: { pos: a.sPos, bone: a.sBone }, touch: feel.touch, press: feel.press, lowest: feel.lowest, crown: feel.crown, shell: feel.shell, wear, prepare, tryCast, tongueSample: () => new THREE.Mesh(tongue.mesh.geometry, tongue.mesh.material), headwear, footwear, fitMap, planOutfits: wardrobe.plan, isCrowded: wardrobe.isCrowded, get wornId() { return headwear.wornId ?? footwear.wornId ?? wardrobe.wornId; }, setFit, setLook, salon, get loaded() { return fur.n; }, get strands() { return wanted; }, get isSmall() { return small; },
    get level() { return level; },
    /** slowly = 털 수를 한 번에 바꾸지 않고 update에서 조금씩 바꾼다. */
    setLevel(n, slowly = false) {
      if (pointsOf(n) !== pointsOf(level)) { fg.dispose(); strip(pointsOf(n)); }
      level = n; U.uEven.value = LEVELS[n].light ? 1 : 0; hair.material = furMat(); wanted = mostOf(n); if (!slowly) dog.setStrands(wanted);
    },
    /** 단계가 높아도 n올보다 많이 그리지 않는다. 화면에서 작게 보여 털이 더 있어도 티가 안 날 때 쓴다. 털 수는 update에서 조금씩 바뀐다. */
    setMost(n) { most = n; wanted = mostOf(level); },
    setStrands(n) { shown = Math.min(n, fur.n); U.uThin.value = Math.min(1, (1 - shown / meta.full) / (1 - THIN)); fg.instanceCount = shown; U.uWide.value = Math.pow(meta.full / shown, 0.62) * 0.80 * widen; wardrobe.show(shown); },   // 올이 적으면 조금 굵게 그려 빈틈을 막는다
    /** 털이 n올일 때만큼 무겁게 그려 본다. 지금 보이는 수의 두 배까지 된다. 0이면 그만둔다. */
    rehearse(n) { extra = Math.max(0, n - shown); spare.visible = extra > 0; spare.material = hair.material; },
    /** 단계 n의 셰이더를 미리 준비한다. 처음 그릴 때 준비하면 화면이 잠깐 멈춘다. */
    warm(n, camera, scene) { return renderer.compileAsync(new THREE.Mesh(fg, furMat(n)), camera, scene); },
    /** 몸과 털과 그림자를 그리는 셰이더를 미리 준비한다. 이미 돌아가는 화면에 새 강아지를 더할 때 화면이 멈추지 않게 한다. */
    async warmBody(camera, scene) {
      const old = renderer.getRenderTarget(), seen = renderer.compileAsync(group, camera, scene);
      renderer.setRenderTarget(rt); const cast = renderer.compileAsync(caster, cam); renderer.setRenderTarget(old); await Promise.all([seen, cast]);
    },
    /** 옷을 그리는 셰이더를 미리 준비한다. */
    async warmClothes(camera, scene) {
      const [cloth, shadow] = wardrobe.samples(), old = renderer.getRenderTarget(), seen = renderer.compileAsync(cloth, camera, scene);
      renderer.setRenderTarget(rt); const cast = renderer.compileAsync(shadow, cam, caster); renderer.setRenderTarget(old); await Promise.all([seen, cast]);
    },
    // 네 발 가운데의 앞뒤 자리(발목 관절은 발바닥 가운데보다 9mm 뒤에 있다)와, 주둥이 끝에서 꼬리털 끝까지의 길이(m). 받침 크기와 카메라 거리를 정하는 데 쓴다
    cm: null, feetZ: 0, length: 0.56, mouth: new THREE.Vector3(), headSize: 1,   // mouth = 처음 자세에서 입의 자리
    /** 그림자를 그릴 둥근 땅. x, z = 받침 가운데가 옮겨 간 자리 */
    setDisc(radius, x = 0, z = 0) { U.uDisc.value.set(x, z + dog.feetZ, radius); },
    /** 카메라의 반대쪽에 난 털을 건너뛴다. 여러 마리를 그릴 때 쓴다. */
    skipBack(on) { U.uFacing.value = on ? -0.35 : -1; },
    /** 화면에서 작게 보이는지. 작으면 느린 기기에서 털 한 올의 점을 줄이고, 친구 강아지는 살도 성기게 그린다. */
    setSmall(isSmall) {
      if (isSmall === small) return;
      const old = pointsOf(level); small = isSmall; if (pointsOf(level) !== old) { fg.dispose(); strip(pointsOf(level)); } wanted = mostOf(level);
      if (dresses) return;
      if (isSmall && !rough) { rough = new THREE.BufferGeometry(); for (const [name, value] of Object.entries(sg.attributes)) rough.setAttribute(name, value); rough.setIndex(new THREE.BufferAttribute(coarsen({ pos: a.sPos, nor: a.sNor, idx: a.sIdx }, 0.006), 1)); }
      skin.geometry = cast.geometry = isSmall ? rough : sg;
    },
    /** 처음 받은 털 사이에 새로 심어 털을 upTo올까지 늘린다. */
    async loadAll(signal, upTo = meta.full) {
      if (fur.n >= upTo) return;
      await salon.grew(await plant(salon.whole, upTo, { skin: { pos: a.sPos, nor: a.sNor, idx: a.sIdx }, meta, reach: breed.reach, eye: rest[1] }, signal));
    },
    update(dt, camera, height) {
      if (shown < wanted) dog.setStrands(Math.min(wanted, Math.ceil(shown * Math.exp(dt * 1.2)))); else if (shown > wanted) dog.setStrands(Math.max(wanted, Math.floor(shown * Math.exp(dt * -4))));
      motion.update(dt); poses.set(motion.now); poses.set(motion.late, NB * 12); boneTexture.needsUpdate = true; U.uTime.value = motion.time; U.uBreath.value = (motion.breath - 0.25) * 0.115 * (1 - motion.walk * 0.5); // 걸을 때 숨이 빨라지므로, 폭까지 그대로면 옷이 통통 튀어 보인다
      U.uTongue.value = Math.min(1, motion.tongue * 3); U.uTravel.value = motion.travel % 0.22; U.uMove.value = motion.roams || motion.isGroundStill ? 0 : Math.min(1, motion.walk * 1.5); wardrobe.pose(motion, Math.min(dt, 0.1), small);
      if (salon.update(dt)) dog.onRedraw();
      const e = motion.b.spine.matrixWorld.elements; U.uBody.value.set(e[12], e[13], e[14] + 0.02); rigidOf('head', rigid); headwear.follow(rigid.matrix); footwear.follow(motion.now); [1, -1].forEach((side, i) => { const { x, y, z, w } = U.uEye.value; eyeNow.set(x * side, y, z).applyMatrix4(rigid.matrix); U.uEyes.value[i].set(eyeNow.x, eyeNow.y, eyeNow.z, w); }); [tongue.from, dog.mouth.toArray()].forEach(([x, y, z], i) => { const m = motion.now.subarray(jaw, jaw + 12); U.uMaw.value[i].set(...[0, 4, 8].map(o => m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3]), tongue.size); }); lids.set(motion.lids, motion.pose.smile); tongue.set(motion.tongue * tongue.reach, motion.curl, motion.now.subarray(jaw, jaw + 12));
      U.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / height;
      U.uUp.value = motion.lift; const { x, z, yaw } = motion.at; if (x !== ground.position.x || z !== ground.position.z) { cam.position.x += x - ground.position.x; cam.position.z += z - ground.position.z; cam.updateMatrixWorld(true); U.uSunMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); } ground.position.set(x, 0, z); ground.rotation.y = yaw + motion.pose.spin * Math.PI * 2;
      const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(caster, cam); renderer.setRenderTarget(old); wardrobe.veil(renderer, camera);
    },
    dispose() {
      for (const o of [group, caster]) o.traverse(x => { x.geometry?.dispose(); x.material?.dispose(); });
      sg.dispose(); rough?.dispose(); U.uPts.value.dispose(); salon.close(); wardrobe.dispose(); headwear.dispose(); footwear.dispose(); boneTexture.dispose(); Object.values(mats).forEach(m => m.dispose()); rt.depthTexture.dispose(); rt.dispose();
    },
  };
  if (!dresses) await breathe();
  dog.setLevel(level); if (meta.breed) setFit(); return dog;
}
