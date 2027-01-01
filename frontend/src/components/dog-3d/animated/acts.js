// 강아지가 한 번씩 하는 몸짓: 하품, 몸 털기, 앉아서 목 긁기, 방방 뛰기, 달리기 전후의 자세.
// 몸짓은 뼈를 직접 돌리지 않고 "서 있는 자세에서 얼마나 달라지는지"만 Pose에 더한다. 관절을 실제로 돌리는 일은 motion.js가 한다.
// 길이는 모두 강아지 크기(m)에 곱하는 값이라 작은 강아지와 큰 강아지가 같은 몸짓을 한다.
// 각도 +X = 앞이 내려감, +Y = 왼쪽을 봄, +Z = 왼쪽이 올라감
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2, D2R = Math.PI / 180;
/** a에서 b까지 켜졌다가 c에서 d까지 꺼진다 */
const during = (a, b, c, d, t) => step(a, b, t) * (1 - step(c, d, t));

export const FEET = ['fL', 'fR', 'hL', 'hR'];

/** 서 있는 자세에서 달라지는 만큼. 매 장면 비우고 다시 채운다. legs = 다리 길이(보통 강아지가 1). 다리가 짧으면 낮게 뛰고 얕게 웅크린다 */
export class Pose {
  constructor() { this.legs = 1; this.feet = Object.fromEntries(FEET.map(f => [f, { x: 0, y: 0, z: 0, tilt: 0, toe: 0, reach: 0, up: 0, ahead: 0 }])); this.turns = {}; this.reset(); }
  reset() {
    this.y = this.z = this.x = 0;       // 몸통을 옮기는 거리
    this.sit = 0;                       // 앉은 정도
    this.rear = 0;                      // 뒷발로 일어선 정도. 앞발은 feet의 reach(0~1)만큼 어깨에서 [위, 앞]으로 다리 길이의 up, ahead배 뻗는다
    this.lift = 0;                      // 네 발까지 함께 뜬 높이
    this.jaw = 0; this.tongue = 0; this.lids = 0; this.smile = 0; this.flap = [0, 0]; this.whip = 0; this.scratch = 0; this.curl = null; this.pant = 0; this.spin = 0; this.excited = 0; this.tuck = 0; this.scratchAt = 0; this.calm = 1; this.stream = 0;
    for (const f of FEET) Object.assign(this.feet[f], { x: 0, y: 0, z: 0, tilt: 0, toe: 0, reach: 0, up: 0, ahead: 0 });
    for (const n in this.turns) this.turns[n].fill(0);
  }
  /** 지금까지 더한 몸짓을 k(0~1)만큼만 남긴다. lids = 몸짓을 빼고 눈을 감은 정도 */
  fade(k, lids) {
    for (const key of ['x', 'y', 'z', 'sit', 'rear', 'lift', 'jaw', 'tongue', 'smile', 'whip', 'scratch', 'spin', 'excited', 'tuck', 'stream']) this[key] *= k;
    this.lids = lids + (this.lids - lids) * k; this.calm = 1 + (this.calm - 1) * k; this.flap[0] *= k; this.flap[1] *= k;
    for (const f of FEET) for (const key in this.feet[f]) this.feet[f][key] *= k; for (const n in this.turns) for (let i = 0; i < 3; i++) this.turns[n][i] *= k;
  }
  turn(name, x = 0, y = 0, z = 0) { const t = this.turns[name] ??= [0, 0, 0]; t[0] += x; t[1] += y; t[2] += z; }
  eachFoot(change) { for (const f of FEET) change(this.feet[f], f[0] === 'f', f[1] === 'L' ? 1 : -1); }
}

/** 몸짓 Q를 k(0~1)만큼만 P에 더한다. 하던 몸짓을 서서히 풀 때 쓴다 */
const AIMS = new Set(['up', 'ahead']), SUMS = ['x', 'y', 'z', 'sit', 'rear', 'lift', 'jaw', 'lids', 'smile', 'whip', 'scratch', 'spin', 'tuck', 'stream'];
export function blend(P, Q, k) {
  for (const n of SUMS) P[n] += Q[n] * k;
  P.tongue = Math.max(P.tongue, Q.tongue * k); P.excited = Math.max(P.excited, Q.excited * k); P.calm *= mix(1, Q.calm, k); P.curl ??= Q.curl; if (Q.scratch) P.scratchAt = Q.scratchAt;
  P.flap[0] += Q.flap[0] * k; P.flap[1] += Q.flap[1] * k;
  for (const n in Q.turns) { const [x, y, z] = Q.turns[n]; P.turn(n, x * k, y * k, z * k); }
  for (const f of FEET) for (const n in P.feet[f]) P.feet[f][n] += (Q.feet[f][n] ?? 0) * (Q.feet[f].reach && AIMS.has(n) ? 1 : k); // 발을 뻗는 자리는 그대로 두고 뻗는 정도(reach)만 줄인다
}

/** 하품: 고개를 들며 입을 크게 벌리고 눈을 감는다. 끝나면 입맛을 한 번 다신다 */
function yawn(P, t) {
  const open = during(0.35, 1.15, 1.95, 2.3, t), k = during(0, 0.7, 2.0, 2.7, t), smack = during(2.5, 2.62, 2.66, 2.8, t) + during(2.86, 2.96, 3.0, 3.12, t);
  P.turn('neck1', -5 * k); P.turn('neck2', -8 * k); P.turn('head', -13 * k, 0, 5 * k); P.turn('chest', -2 * k);
  P.jaw += 27 * open + 7 * smack; P.tongue += 0.7 * during(0.7, 1.2, 1.8, 2.15, t); P.lids += during(0.3, 0.8, 2.1, 2.5, t);
  P.y -= 0.006 * k; P.z -= 0.008 * k; P.flap[0] += -10 * k; P.flap[1] += -10 * k; P.calm *= 1 - 0.7 * k;
}

/** 몸 털기: 머리에서 시작한 비틀림이 꼬리까지 내려간다 */
function shake(P, t) {
  const f = TAU * 5.2, on = lag => during(0.25 + lag, 0.5 + lag, 1.25 + lag, 1.6 + lag, t), wave = lag => Math.sin(f * (t - lag)), k = during(0, 0.3, 1.7, 2.1, t);
  const [h, c, s, p] = [on(0), on(0.12), on(0.24), on(0.36)];
  P.turn('head', 9 * k, 0, 30 * h * wave(0)); P.turn('neck2', 6 * k, 0, 14 * h * wave(0.02)); P.turn('neck1', 8 * k, 0, 9 * h * wave(0.035));
  P.turn('chest', 0, 0, 14 * c * wave(0.07)); P.turn('spine', 0, 0, -9 * s * wave(0.085)); P.turn('pelvis', 0, 5 * p * wave(0.12), 13 * p * wave(0.12));
  P.flap[0] += 42 * h * (0.45 + 0.55 * wave(0.05)); P.flap[1] += 42 * h * (0.45 - 0.55 * wave(0.05)); P.whip += 34 * p * wave(0.17);
  P.lids += during(0.1, 0.3, 1.45, 1.8, t); P.y -= 0.014 * k; P.calm *= 1 - 0.8 * k; P.jaw += 5 * h;
  P.eachFoot((q, front, side) => { q.x += 0.010 * side * k; });
}

/** 앉아서 뒷발로 목 긁기. 왼쪽 뒷발을 쓴다 */
function scratch(P, t) {
  const sit = during(0, 0.75, 4.1, 4.8, t), up = during(0.85, 1.35, 3.45, 3.9, t), go = during(1.3, 1.5, 3.2, 3.5, t), beat = Math.sin(TAU * 5.6 * t);
  P.sit = Math.max(P.sit, sit); P.scratch = up; P.scratchAt = go * beat;
  P.turn('neck1', 5 * up, 14 * up, -11 * up); P.turn('neck2', 4 * up, 14 * up, -14 * up + go * beat * 1.2); P.turn('head', 4 * up + go * beat * 1.6, 6 * up, -17 * up + go * beat * 2);
  P.turn('chest', 0, 8 * up, -3 * up); P.turn('spine', 0, 7 * up, 3 * up); P.turn('pelvis', 0, 2 * up, 7 * up); P.x -= 0.010 * up;
  P.lids += 0.8 * up; P.jaw += 4 * go; P.calm *= 1 - 0.8 * sit; P.flap[0] += 6 * go * beat;
}

/**
 * 제자리에서 여러 번 뛰는 박자. 땅에 닿을 때 몸이 내려앉는 빠르기를 떨어지던 빠르기에 맞춰, 뛸 때마다 몸이 덜컥거리지 않는다.
 * air = 발까지 뜬 정도(0~1), dip = 다리를 굽힌 정도(0~1), rise = 오르는 빠르기(1)에서 내리는 빠르기(-1), turned = 뜬 동안만 늘어나는 뛴 횟수
 */
const READY = 0.16, SETTLE = 0.28; // 처음 웅크리는 시간과 마지막에 다시 서는 시간(초)
function bounce(t, hops, up, down) {
  const k = t - READY - down / 2, period = up + down, n = Math.floor(k / period), u = k - Math.max(0, n) * period;
  if (t < READY) return { air: 0, dip: step(0, READY, t), rise: 0, turned: 0 };
  if (k < 0) { const g = (t - READY) / down * Math.PI; return { air: 0, dip: Math.cos(g), rise: Math.sin(g), turned: 0 }; }
  if (n < hops && u < up) { const a = u / up; return { air: 4 * a * (1 - a), dip: 0, rise: 1 - 2 * a, turned: n + step(0, 1, a) }; }
  const last = k - hops * period + down, g = (n < hops - 1 ? u - up : last) / down;
  if (n < hops - 1 || g < 0.5) return { air: 0, dip: Math.sin(Math.PI * g), rise: -Math.cos(Math.PI * g), turned: Math.min(n + 1, hops) };
  return { air: 0, dip: 1 - step(0, SETTLE, last - down / 2), rise: 0, turned: hops };
}
/** high만큼 뛸 때, 땅에 닿은 시간 동안 다리를 굽히는 깊이 */
const depth = (high, up, down) => 4 * high * down / (Math.PI * up);

/** 반가워서 사람에게 매달리려는 듯 앞발을 높이 들고 뒷발로 껑충껑충 뛴다. 두 번 뛰고 내려왔다가 다시 일어나 세 번 뛴다 */
const SLANT = 32;                                 // 정면으로 서면 사람처럼 보여서 몸은 이만큼(도) 비스듬히 두고 고개만 돌린다
const UPS = [[0, 2], [1.55, 3]], JOY = [0.30, 0.22]; // [시작하는 때, 뛰는 횟수], [떠 있는 시간, 땅에 닿은 시간]
function joy(P, t, toward, facing) {
  const face = during(0, 0.35, 3.5, 4.0, t), glee = during(0, 0.2, 3.5, 3.9, t), [up, down] = JOY; let rear = 0, air = 0, dip = 0, side = 0;
  for (const [from, hops] of UPS) {
    const at = t - from, land = READY + hops * (up + down); if (at < 0) continue;
    const b = bounce(at, hops, up, down); air += b.air; dip += b.dip; rear += during(READY - 0.02, READY + 0.34, land - 0.02, land + 0.32, at); side += b.air * (Math.floor(b.turned) % 2 ? 1 : -1);
  }
  const high = 0.056 * P.legs; P.rear = rear; P.lift += high * air; P.y -= mix(0.030 * P.legs, depth(high, up, down), rear) * dip; P.spin = (facing - SLANT * toward * D2R) / TAU * face; const gaze = SLANT * toward * face;
  P.turn('pelvis', 5 * dip * (1 - rear) - 4 * air, 0, 3 * side); P.turn('spine', 5 * dip * rear); P.turn('neck1', 3 * air, 0.25 * gaze); P.turn('neck2', 0, 0.30 * gaze); P.turn('head', 2 * air - 3 * dip, 0.40 * gaze, -5 * side);
  const beat = TAU * 2.3 * t; P.eachFoot((q, front, s) => {   // 앞발은 두 발을 함께 들고 번갈아 허우적거린다. 손목은 늘어뜨려 발등이 보인다
    if (front) { const w = Math.sin(beat + (s > 0 ? 0 : Math.PI * 0.8)), v = Math.cos(beat + (s > 0 ? 0 : Math.PI * 0.8)); q.reach = rear; q.up = 0.07 + 0.12 * w + 0.03 * air; q.ahead = 0.70 + 0.09 * v; q.tilt += (-16 - 16 * w) * rear; q.toe += (26 - 16 * w) * rear; }
    else { q.x += 0.012 * s * rear; q.y += 0.012 * air * rear; q.z -= 0.008 * air * rear; q.tilt += (-22 + 20 * air) * rear; q.toe += 34 * air * rear; }
  });
  P.jaw += 15 * glee; P.tongue += 0.85 * glee; P.excited = glee; P.flap[0] += (16 * air - 8 * dip) * rear; P.flap[1] += (16 * air - 8 * dip) * rear;
}

/** 코 핥기: 혀를 내밀어 코 쪽으로 말아 올린다. 두 번 */
function nose(P, t) {
  const k = during(0, 0.2, 1.35, 1.6, t), one = at => { const u = clamp((t - at) / 0.55); return u > 0 && u < 1 ? u : 0; }, u = one(0.15) || one(0.8);
  P.turn('head', -5 * k); P.jaw += 12 * k + 5 * Math.sin(Math.PI * u); P.tongue += 1.75 * Math.pow(Math.sin(Math.PI * u), 0.7); P.curl = 0.30 + 0.75 * step(0.15, 0.75, u);
}

/** 헥헥거리기: 입을 벌리고 혀를 늘어뜨린 채 빠르게 숨 쉰다. k = 0(입 다묾)~1. 몇 번 헥헥하다 잠깐 느려진다 */
export function pant(P, t, k) {
  const fast = 0.75 + 0.25 * Math.sin(t * 0.9), beat = Math.sin(TAU * 2.9 * t + 1.2 * Math.sin(t * 0.8));
  P.jaw += (15 + 3.4 * beat * fast) * k; P.tongue = Math.max(P.tongue, (0.86 + 0.10 * beat * fast) * step(0.35, 1, k)); if (P.curl === null) P.curl = 0;
  P.pant = k; P.y += 0.0006 * beat * k; P.turn('head', -2.5 * k + 0.45 * beat * k); P.turn('chest', 0.25 * beat * k);
}

/** 옷이 잘 맞을 때: 폴짝폴짝 네 번 뛰며 제자리에서 한 바퀴 돈다. 발이 땅에 닿은 동안에는 돌지 않는다 */
const TURNS = 4, SPIN = [0.27, 0.19];
function spin(P, t) {
  const { air, dip, rise, turned } = bounce(t, TURNS, ...SPIN), high = 0.045 * P.legs, k = during(0, 0.2, 2.0, 2.4, t), ahead = during(0.1, 0.35, 1.6, 2.0, t);
  P.lift += high * air; P.y -= depth(high, ...SPIN) * dip; P.spin = turned / TURNS; P.turn('pelvis', -8 * rise); P.turn('spine', 2 * dip, 7 * ahead); P.turn('neck1', 3 * rise - 4 * k, 10 * ahead); P.turn('head', 4 * rise - 3 * dip);
  P.eachFoot((q, front) => { q.y += (front ? 0.020 : 0.010) * air; q.z += (front ? 0.010 : -0.014) * air; q.tilt += (front ? 42 : 28) * air; q.toe += (front ? 52 : 42) * air; });
  P.jaw += 15 * k; P.tongue += 0.8 * k; P.excited = k; const flap = 14 * air - 9 * rise * (1 - dip); P.flap[0] += flap; P.flap[1] += flap;
}

/** 옷이 작을 때: 낑낑대며 몸을 비틀고 제 몸을 돌아본다 */
function wriggle(P, t, toward) {
  const k = during(0, 0.35, 2.7, 3.1, t), a = Math.sin(TAU * 1.15 * t), b = Math.sin(TAU * 1.15 * t - 1.1), back = during(1.5, 1.95, 2.5, 2.9, t) * toward;
  P.y -= 0.022 * k; P.x += 0.010 * a * k; P.turn('pelvis', 0, 9 * b * k, 9 * a * k); P.turn('spine', -3 * k, -10 * a * k, -6 * b * k); P.turn('chest', 3 * k, 8 * b * k, 9 * a * k);
  P.turn('neck1', 10 * k, 24 * back, -4 * a * k); P.turn('neck2', 8 * k, 30 * back, -5 * b * k); P.turn('head', 4 * k, 26 * back, -9 * a * k);
  P.flap[0] -= 6 * k; P.flap[1] -= 6 * k; P.lids += 0.8 * k; P.calm *= 1 - 0.85 * k; P.tuck = k;
  const paw = Math.max(0, Math.sin(TAU * 1.15 * t)) * k * (1 - Math.abs(back)); P.feet.fR.y += 0.030 * paw; P.feet.fR.z += 0.014 * paw; P.feet.fR.tilt += 40 * paw; P.feet.fR.toe += 45 * paw;
}

/** 옷이 클 때: 헐렁한 옷을 돌아보고 털어 낸다 */
function loose(P, t, toward) {
  const look = during(0, 0.4, 0.95, 1.3, t), s = toward; P.turn('neck1', 4 * look, 24 * s * look); P.turn('neck2', 4 * look, 30 * s * look); P.turn('head', 0, 24 * s * look, 6 * s * look); P.calm *= 1 - 0.5 * look;
  if (t > 1.1) shake(P, t - 1.1);
}

/** 먹으면 안 되는 것: 고개를 홱 돌리고 뒤로 물러난다 */
function refuse(P, t, toward) {
  const smell = during(0, 0.3, 0.45, 0.7, t), k = during(0.55, 0.85, 2.6, 3.1, t), no = during(0.9, 1.0, 1.7, 1.9, t) * Math.sin(TAU * 2.1 * (t - 0.9));
  const s = toward; P.turn('neck1', 9 * smell - 6 * k, 18 * s * k); P.turn('neck2', 5 * smell - 6 * k, 27 * s * k + 5 * no); P.turn('head', -4 * smell - 12 * k, 28 * s * k + 11 * no, -5 * s * k);
  P.z += 0.010 * smell - 0.026 * k; P.y -= 0.008 * k; P.turn('pelvis', -2.5 * k); P.lids += 0.85 * k; P.flap[0] -= 8 * k; P.flap[1] -= 8 * k; P.calm *= 1 - 0.95 * k; P.tuck = 0.7 * k;
}

/** 모르겠는 것: 고개만 갸웃한다. 좋다거나 싫다는 몸짓은 섞지 않는다 */
function puzzled(P, t, toward) {
  const s = toward, a = during(0.1, 0.4, 1.2, 1.5, t), b = during(1.35, 1.65, 2.5, 2.85, t); P.turn('neck1', 0, 0, 4 * a - 4 * b); P.turn('neck2', 0, 14 * s * (a + b), 10 * a - 10 * b); P.turn('head', 2 * (a + b), 16 * s * (a + b), 24 * a - 24 * b); P.flap[0] += 5 * (a + b); P.flap[1] += 5 * (a + b); P.calm *= 1 - 0.75 * Math.max(a, b);
}

/** 눈 깜빡임 */
export const blink = t => [[4.3, 2.1], [11.7, 7.4]].reduce((sum, [every, at]) => { const u = (t % every - at) / 0.055; return sum + Math.exp(-u * u); }, 0);

export const ACTS = { yawn: { run: yawn, seconds: 3.2 }, shake: { run: shake, seconds: 2.1 }, scratch: { run: scratch, seconds: 4.8 }, nose: { run: nose, seconds: 1.6 }, joy: { run: joy, seconds: 4.0 }, spin: { run: spin, seconds: 2.4 }, wriggle: { run: wriggle, seconds: 3.1 }, loose: { run: loose, seconds: 3.2 }, refuse: { run: refuse, seconds: 3.1 }, puzzled: { run: puzzled, seconds: 2.9 } };
/** 이 몸짓을 하는 동안은 헥헥거리지 않는다 */
export const QUIET = new Set(['yawn', 'shake', 'scratch', 'nose', 'joy', 'spin', 'wriggle', 'loose', 'refuse', 'puzzled']);
export { during, step, mix, clamp };
