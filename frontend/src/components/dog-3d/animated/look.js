// 특징 값(DogLook) → 셰이더 값. 귀 모양, 털 색, 곱슬함, 털 길이를 바꾼다.
// 좌표: 치수를 맞추기 전(fitPos를 거치기 전) 기본 자세. 위 +Y, 앞 +Z.
import * as THREE from 'three';
import { TONE_GLSL, toneUniforms } from './tones.js';

/** 이 범위를 넘으면 모양이 부자연스러워서 멈춘다. */
export const LOOK_LIMIT = { earLength: [0.5, 1.6], furLength: [0.2, 1.3], curl: [0, 1] };

// 귀 모양: lift = 뿌리에서 들어 올리는 각도, fold = 가운데에서 앞으로 접는 각도, yaw = 귓속이 앞을 보게 돌리는 각도,
// taper = 끝으로 갈수록 좁아지는 정도, long = 기본 길이, hair = 귀 털 길이, swing = 고개를 숙일 때 흔들리는 정도
const EARS = {
  drop: { lift: 0, fold: 0, yaw: 0, taper: 0, long: 1, hair: 1, swing: 1 },
  semi: { lift: 142, fold: 128, yaw: 48, taper: 0.45, long: 1.25, hair: 0.36, swing: 0.3 },
  prick: { lift: 150, fold: 0, yaw: 52, taper: 0.68, long: 1.25, hair: 0.26, swing: 0.1 },
};
// 뒤에 있을수록 앞의 색을 덮는다. LOOK_GLSL의 tint와 순서가 같아야 한다.
const PARTS = ['base', 'back', 'belly', 'chest', 'legs', 'head', 'muzzle', 'tail', 'ears'];

export const lookUniforms = () => ({
  ...toneUniforms(),
  uTint: { value: PARTS.map(() => new THREE.Vector4()) }, // 부위별 색(선형)과 쓰는지(0 또는 1)
  uCurl: { value: 1 }, uFurLong: { value: 1 },
  uEar: { value: new THREE.Vector4(0, 0, 0, 0) }, // 들어 올림, 접음, 돌림(라디안), 좁아짐
  uEar2: { value: new THREE.Vector2(1, 1) }, // 귀 길이, 귀 털 길이
});

// 입력한 색이 화면에서 흰 털과 비슷한 비율로 어두워지게 미리 고친다.
// dog.js의 tone()은 어두운 색에서 가장 작은 성분을 깎아 색이 어둡고 진해지므로, 깎일 만큼 더해 둔다.
// LIGHT는 몸 옆면이 받는 빛의 세기, KEEP은 화면 색을 재서 맞춘 값이다.
const LIGHT = 0.45, KEEP = 0.85;
function forScreen(c) {
  const low = Math.min(c.r, c.g, c.b), y = low * LIGHT, cut = (y < 0.04 ? Math.sqrt(y / 6.25) : y + 0.04) - y;
  return c.addScalar(cut / LIGHT * KEEP * (1 - THREE.MathUtils.smoothstep(low, 0.3, 0.7)));
}

const pick = (v, limit) => (typeof v === 'number' && Number.isFinite(v) ? THREE.MathUtils.clamp(v, ...limit) : null);

/** 이 코드가 아는 형식의 특징 값인지 */
export const isLook = (look) => look?.version === 2;

/**
 * 강아지에 칠할 부위별 색. 한 색 3D는 두 색을 나눠 칠할 자리가 없으므로, 흰 털이 더 넓으면 온몸을 흰 털 색으로 한다.
 * 이때 흰 털의 색을 못 읽었으면 아무 색도 쓰지 않아 3D의 원래 색이 남는다.
 */
function coatColors({ colors, whiteShare }, tones) {
  return tones || !(whiteShare > 0.5) ? colors : { base: colors?.white };
}

/** 셰이더 값을 바꾸고, 귀 흔들림과 털 굵기를 돌려준다. look이 없거나 null인 칸은 기본 강아지를 따른다. */
// breed가 있으면(말티푸가 아니면) 귀 모양·곱슬함은 품종 파일에 이미 들어 있으므로 바꾸지 않고 색, 털 길이, 비율만 바꾼다.
// tones = 기본 강아지의 흰 털과 색 있는 털(tones.js). 있으면 흰 털은 사진에서 흰 색을 읽었을 때만 바꾼다.
export function applyLook(U, look, breed = null, tones = null) {
  const known = isLook(look) ? look : {}, hasHex = (v) => /^#[0-9a-f]{6}$/i.test(v ?? ''), colors = coatColors(known, tones);
  PARTS.forEach((name, i) => {
    const hex = colors?.[name], t = U.uTint.value[i], ok = hasHex(hex);
    const c = forScreen(new THREE.Color(ok ? hex : '#000000')); t.set(c.r, c.g, c.b, ok ? 1 : 0);
  });
  const white = known.colors?.white, pale = new THREE.Color(hasHex(white) ? white : '#000000');
  if (tones) { U.uPale.value.set(...tones.pale, 1); U.uDeep.value.set(...tones.deep); }
  U.uWhite.value.set(pale.r, pale.g, pale.b, tones && hasHex(white) ? 1 : 0);
  U.uCurl.value = breed ? 1 : pick(known.curl, LOOK_LIMIT.curl) ?? 1;
  U.uFurLong.value = pick(known.furLength, LOOK_LIMIT.furLength) ?? 1;
  const ear = breed ? { ...EARS.drop, swing: breed.earSwing } : EARS[known.ears?.shape] ?? EARS.drop, rad = THREE.MathUtils.degToRad;
  U.uEar.value.set(rad(ear.lift), rad(ear.fold), rad(ear.yaw), ear.taper);
  U.uEar2.value.set(breed ? 1 : ear.long * (pick(known.ears?.length, LOOK_LIMIT.earLength) ?? 1), ear.hair);
  return { earSwing: ear.swing, widen: Math.pow(U.uFurLong.value, -0.35) }; // 털이 짧으면 조금 굵게 그려 살이 비치지 않게 한다
}

// 몸, 털, 그림자 셰이더가 모두 이 함수를 써서 귀의 살과 털이 함께 움직인다. EAR_L, EAR_R은 귀뼈 번호
export const LOOK_GLSL = TONE_GLSL + /* glsl */`
uniform vec4 uTint[9]; uniform float uCoatRef, uCurl, uFurLong, uEarUp; uniform vec4 uEar; uniform vec2 uEar2;
const vec3 EAR_AT = vec3(.041, .360, .180); const vec2 EAR_DOWN = vec2(.292, -.956);   // 귀뿌리, 늘어진 귀가 뻗은 방향
// 귀에 속한 정도. 귀뼈 비율은 귀뿌리 쪽에서 일부러 줄여 둔 값이라 되돌려서 쓴다
float earPart(vec3 p, vec3 id, vec3 w) {
  vec3 on = step(abs(id - float(EAR_L)), vec3(.5)) + step(abs(id - float(EAR_R)), vec3(.5)); float e = dot(on, w); if (uEarUp > .5) return smoothstep(.25, .7, e);
  return smoothstep(.25, .7, e / max(1. - smoothstep(.340, .366, p.y), .06)) * step(p.y, .364);
}
mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// 귀를 뿌리부터 끝까지 따라가며 굽힌다. turn은 그 자리의 털과 법선이 돌아간 만큼
vec3 earShape(vec3 p, float e, out mat3 turn) {
  turn = mat3(1.); if (e < .01 || (uEar.x == 0. && uEar2.x == 1.)) return p;
  float side = p.x < 0. ? -1. : 1.; vec3 q = vec3(p.x * side, p.y, p.z) - EAR_AT; float s = dot(q.xy, EAR_DOWN); if (s <= 0.) return p;
  float off = dot(q.xy, vec2(-EAR_DOWN.y, EAR_DOWN.x)), u = s / .066, ds = s * uEar2.x / 10., th = 0.; vec2 at = vec2(0.);
  for (int i = 0; i < 10; i++) { float v = u * (float(i) + .5) / 10.; at += spin(uEar.x * smoothstep(0., .22, v) - uEar.y * smoothstep(.42, .70, v)) * EAR_DOWN * ds; }
  th = uEar.x * smoothstep(0., .22, u) - uEar.y * smoothstep(.42, .70, u);
  vec2 n = spin(th) * vec2(-EAR_DOWN.y, EAR_DOWN.x); float yaw = uEar.z * smoothstep(0., .35, u); vec3 r = vec3(at + n * off, q.z * (1. - uEar.w * smoothstep(.15, 1.05, u)));
  mat2 R = spin(th); float c = cos(yaw), k = sin(yaw); mat3 Y = mat3(c, 0., k, 0., 1., 0., -k, 0., c), M = mat3(side, 0., 0., 0., 1., 0., 0., 0., 1.);
  turn = M * Y * mat3(R[0], 0., R[1], 0., 0., 0., 1.) * M; r = Y * r + EAR_AT; r.x *= side; return mix(p, r, e);
}
// 귀를 들어 올리면 귀와 그 귀가 덮고 있던 머리 옆에서, 늘어져 있을 때 계산해 둔 그늘을 걷어 낸다
float earOpen(vec3 p, float e) {
  float ax = abs(p.x), under = smoothstep(.026, .034, ax) * smoothstep(.262, .285, p.y) * smoothstep(.125, .145, p.z) * (1. - smoothstep(.205, .230, p.z));
  return max(e, under) * smoothstep(0., 1.5, uEar.x);
}
// 들어 올린 귀의 뿌리 쪽 털은 옆으로 뻗치지 않게 짧게 줄인다
float earHair(vec3 p, float e) {
  float root = smoothstep(.030, .038, abs(p.x)) * smoothstep(.328, .345, p.y) * smoothstep(.140, .152, p.z) * (1. - smoothstep(.208, .220, p.z)) * smoothstep(0., 1.5, uEar.x);
  return mix(1., uEar2.y, e) * mix(1., mix(.38, .6, e), root);
}
// 부위별 색. 원래 색의 밝기 차이(눈물 자국, 올마다 다른 색)는 남긴다
vec3 tint(vec3 alb, vec3 p, float ear) {
  float ax = abs(p.x), head = smoothstep(.17, .195, p.z + (p.y - .25) * .5), leg = 1. - smoothstep(.10, .155, p.y);
  float tail = smoothstep(.262, .285, p.y) * (1. - smoothstep(-.170, -.150, p.z)), m[9];
  m[0] = 1.; m[1] = smoothstep(.225, .262, p.y); m[2] = (1. - smoothstep(.185, .212, p.y)) * smoothstep(-.12, -.07, p.z) * (1. - smoothstep(.03, .07, p.z)) * (1. - smoothstep(.030, .044, ax) * (1. - smoothstep(-.07, -.03, p.z))); m[3] = smoothstep(.09, .125, p.z) * (1. - smoothstep(.235, .265, p.y));
  m[4] = leg; m[5] = head; m[6] = smoothstep(.232, .252, p.z) * (1. - smoothstep(.318, .334, p.y)); m[7] = tail; m[8] = ear;
  vec4 c = vec4(0.); for (int i = 0; i < 9; i++) c = mix(c, vec4(uTint[i].rgb, 1.), m[i] * uTint[i].a);
  if (uPale.a > 0.) return mix(alb, twoTone(alb, c.rgb), c.a);
  float shade = clamp(dot(alb, vec3(.3333)) / uCoatRef, .3, 1.12); return mix(alb, c.rgb * shade, c.a);
}
// 곧은 털이 눕는 방향
vec3 flow(vec3 p, float ear) {
  float head = smoothstep(.18, .21, p.z + (p.y - .25) * .5), leg = 1. - smoothstep(.12, .17, p.y), tail = smoothstep(.275, .3, p.y) * (1. - smoothstep(-.17, -.15, p.z));
  vec3 f = mix(vec3(0., -.35, -.94), vec3(0., -.98, -.1), leg); f = mix(f, normalize(p - vec3(0., .322, .300) + vec3(0., 0., -.02)), head);
  f = mix(f, normalize(p - vec3(0., .305, -.150) + vec3(0., 0., -.01)), tail); return mix(f, vec3(EAR_DOWN.x * sign(p.x), EAR_DOWN.y, 0.), ear);
}`;
