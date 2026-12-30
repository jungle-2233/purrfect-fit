// 강아지가 한 번씩 하는 몸짓: 하품, 몸 털기, 앉아서 목 긁기, 방방 뛰기, 달리기 전후의 자세.
// 몸짓은 뼈를 직접 돌리지 않고 "서 있는 자세에서 얼마나 달라지는지"만 Pose에 더한다. 관절을 실제로 돌리는 일은 motion.js가 한다.
// 길이는 모두 강아지 크기(m)에 곱하는 값이라 작은 강아지와 큰 강아지가 같은 몸짓을 한다.
// 각도 +X = 앞이 내려감, +Y = 왼쪽을 봄, +Z = 왼쪽이 올라감
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
/** a에서 b까지 켜졌다가 c에서 d까지 꺼진다 */
const during = (a, b, c, d, t) => step(a, b, t) * (1 - step(c, d, t));

export const FEET = ['fL', 'fR', 'hL', 'hR'];

/** 서 있는 자세에서 달라지는 만큼. 매 장면 비우고 다시 채운다 */
export class Pose {
  constructor() { this.feet = Object.fromEntries(FEET.map(f => [f, { x: 0, y: 0, z: 0, tilt: 0, toe: 0, reach: 0, up: 0, ahead: 0 }])); this.turns = {}; this.reset(); }
  reset() {
    this.y = this.z = this.x = 0;       // 몸통을 옮기는 거리
    this.sit = 0;                       // 앉은 정도
    this.rear = 0;                      // 뒷발로 일어선 정도. 앞발은 feet의 reach(0~1)만큼 어깨에서 [위, 앞]으로 다리 길이의 up, ahead배 뻗는다
    this.lift = 0;                      // 네 발까지 함께 뜬 높이
    this.jaw = 0; this.tongue = 0; this.lids = 0; this.smile = 0; this.flap = [0, 0]; this.whip = 0; this.scratch = 0; this.curl = null; this.pant = 0; this.spin = 0; this.excited = 0; this.tuck = 0; this.scratchAt = 0; this.calm = 1;
    for (const f of FEET) Object.assign(this.feet[f], { x: 0, y: 0, z: 0, tilt: 0, toe: 0, reach: 0, up: 0, ahead: 0 });
    for (const n in this.turns) this.turns[n].fill(0);
  }
  turn(name, x = 0, y = 0, z = 0) { const t = this.turns[name] ??= [0, 0, 0]; t[0] += x; t[1] += y; t[2] += z; }
  eachFoot(change) { for (const f of FEET) change(this.feet[f], f[0] === 'f', f[1] === 'L' ? 1 : -1); }
}

/** 하품: 고개를 들며 입을 크게 벌리고 눈을 감는다. 끝나면 입맛을 한 번 다신다 */
function yawn(P, t) {
  const open = during(0.35, 1.15, 1.95, 2.3, t), k = during(0, 0.7, 2.0, 2.7, t), tremble = open * Math.sin(t * 38) * 0.35, smack = during(2.5, 2.62, 2.66, 2.8, t) + during(2.86, 2.96, 3.0, 3.12, t);
  P.turn('neck1', -5 * k); P.turn('neck2', -8 * k); P.turn('head', -13 * k + tremble, 0, 5 * k); P.turn('chest', -2 * k);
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
  P.turn('neck1', 4 * up, 10 * up, -8 * up); P.turn('neck2', 5 * up, 12 * up, -12 * up + go * beat * 1.2); P.turn('head', 6 * up + go * beat * 1.6, 6 * up, -17 * up + go * beat * 2);
  P.turn('chest', 0, 7 * up, 0); P.turn('spine', 0, 7 * up, 5 * up); P.turn('pelvis', 0, 4 * up, 7 * up + go * beat * 0.8);
  P.lids += 0.8 * up; P.jaw += 4 * go; P.calm *= 1 - 0.8 * sit; P.flap[0] += 6 * go * beat;
}

/** 한 번 뛰는 모양. u = 0~1 */
function hop(P, u, high) {
  const crouch = u < 0.3 ? Math.sin(Math.PI * step(0, 0.3, u) * 0.5) * (1 - step(0.2, 0.32, u)) : during(0.84, 0.92, 0.92, 1, u), a = clamp((u - 0.28) / 0.6), air = u > 0.28 && u < 0.88 ? 4 * a * (1 - a) : 0;
  P.lift += high * air; P.y -= 0.036 * crouch; const nose = air > 0 ? mix(-13, 9, a) * Math.min(1, air * 2) : 0;
  P.turn('pelvis', nose); P.turn('neck1', -nose * 0.4 - 4 * crouch); P.turn('head', -nose * 0.5 - 4 * crouch);
  P.eachFoot((q, front) => { q.y += (front ? 0.022 : 0.012) * air; q.z += (front ? 0.012 : -0.018) * air; q.tilt += (front ? 46 : 34) * air; q.toe += (front ? 60 : 50) * air; });
  P.flap[0] += 26 * (u > 0.5 ? air : -air * 0.4); P.flap[1] += 26 * (u > 0.5 ? air : -air * 0.4);
}

/** 반가워서 사람에게 매달리려는 듯 앞발을 높이 들고 뒷발로 껑충껑충 뛴다. 두 번 뛰고 내려왔다가 다시 일어나 세 번 뛴다 */
const HOP = 0.44, UPS = [[0.26, 2], [1.86, 3]];   // [일어나는 때, 뛰는 횟수]
function joy(P, t, toward, facing) {
  const face = during(0, 0.35, 3.5, 4.0, t), glee = during(0, 0.2, 3.5, 3.9, t); let rear = 0, air = 0, crouch = during(0, 0.16, 0.20, 0.40, t), side = 0;
  for (const [from, hops] of UPS) {
    const end = from + 0.12 + hops * HOP; rear += during(from, from + 0.30, end, end + 0.30, t); crouch += during(from - 0.16, from - 0.04, from, from + 0.18, t) * 0.8 + during(end + 0.18, end + 0.30, end + 0.34, end + 0.50, t) * 0.7;
    const n = Math.floor((t - from - 0.06) / HOP), u = (t - from - 0.06) / HOP - n; if (n >= 0 && n < hops) { const a = clamp((u - 0.12) / 0.62); air = 4 * a * (1 - a); side = (n % 2 ? 1 : -1) * Math.sin(Math.PI * u); crouch += 0.55 * during(0.70, 0.84, 0.90, 1, u); }
  }
  P.rear = Math.min(1, rear); P.lift += 0.068 * air * P.rear; P.y -= 0.036 * crouch; P.spin = facing / TAU * 0.72 * face; P.turn('pelvis', 5 * crouch * (1 - P.rear) - 4 * air, 0, 4 * side); P.turn('head', -3 * crouch, 0, -7 * side); P.turn('neck1', 5 * crouch * P.rear - 4 * air);
  const beat = TAU * 2.6 * t; P.eachFoot((q, front, s) => {   // 앞발은 번갈아 위로 뻗었다가 끌어내린다
    if (front) { const w = Math.sin(beat + (s > 0 ? 0 : Math.PI * 0.8)), v = Math.cos(beat + (s > 0 ? 0 : Math.PI * 0.8)); q.reach = P.rear; q.up = 0.10 + 0.30 * w + 0.12 * air; q.ahead = 0.70 + 0.10 * v; q.tilt += (-34 - 30 * w) * P.rear; q.toe += (-20 - 34 * w) * P.rear; }
    else { q.z += 0.030 * P.rear; q.x += 0.006 * s * P.rear; q.y += 0.006 * air * P.rear; q.tilt += (10 + 24 * air) * P.rear; q.toe += 40 * air * P.rear; }
  });
  P.jaw += 15 * glee; P.tongue += 0.85 * glee; P.excited = glee; P.flap[0] += (20 * air - 10 * crouch) * P.rear; P.flap[1] += (20 * air - 10 * crouch) * P.rear;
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
  P.pant = k; P.y += 0.0009 * beat * k; P.turn('head', -2.5 * k + 0.7 * beat * k); P.turn('chest', 0.35 * beat * k);
}

/** 옷이 잘 맞을 때: 폴짝거리며 제자리에서 한 바퀴 돈다 */
function spin(P, t) {
  const n = Math.floor(t / 0.36), u = t / 0.36 - n, k = during(0, 0.2, 1.9, 2.3, t);
  if (n < 5) hop(P, u, 0.045); P.spin = step(0.1, 1.8, t); P.turn('neck1', -4 * k, 12 * during(0.1, 0.5, 1.3, 1.8, t)); P.turn('spine', 0, 9 * during(0.1, 0.5, 1.3, 1.8, t));
  P.jaw += 15 * k; P.tongue += 0.8 * k; P.excited = k;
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

/** 먹어도 되는 것: 킁킁 냄새를 맡으며 꼬리를 흔든다 */
function sniff(P, t) {
  const k = during(0, 0.45, 2.8, 3.2, t), q = Math.max(0, Math.sin(TAU * 4.2 * t)) * during(0.4, 0.6, 2.5, 2.8, t), slow = Math.sin(TAU * 0.55 * t);
  P.turn('neck1', 17 * k + 1.5 * q); P.turn('neck2', 13 * k, 3 * slow * k); P.turn('head', -17 * k - 3.2 * q, 6 * slow * k, 3 * slow * k); P.z += 0.018 * k; P.excited = k; P.flap[0] += 3 * q; P.flap[1] += 3 * q;
}

/** 모르겠는 것: 고개만 갸웃한다. 좋다거나 싫다는 몸짓은 섞지 않는다 */
function puzzled(P, t, toward) {
  const s = toward, a = during(0.1, 0.4, 1.2, 1.5, t), b = during(1.35, 1.65, 2.5, 2.85, t); P.turn('neck1', 0, 0, 4 * a - 4 * b); P.turn('neck2', 0, 14 * s * (a + b), 10 * a - 10 * b); P.turn('head', 2 * (a + b), 16 * s * (a + b), 24 * a - 24 * b); P.flap[0] += 5 * (a + b); P.flap[1] += 5 * (a + b); P.calm *= 1 - 0.75 * Math.max(a, b);
}

/** 눈 깜빡임 */
export const blink = t => [[4.3, 2.1], [11.7, 7.4]].reduce((sum, [every, at]) => { const u = (t % every - at) / 0.055; return sum + Math.exp(-u * u); }, 0);

export const ACTS = { yawn: { run: yawn, seconds: 3.2 }, shake: { run: shake, seconds: 2.1 }, scratch: { run: scratch, seconds: 4.8 }, nose: { run: nose, seconds: 1.6 }, joy: { run: joy, seconds: 4.0 }, spin: { run: spin, seconds: 2.3 }, wriggle: { run: wriggle, seconds: 3.1 }, loose: { run: loose, seconds: 3.2 }, refuse: { run: refuse, seconds: 3.1 }, sniff: { run: sniff, seconds: 3.2 }, puzzled: { run: puzzled, seconds: 2.9 } };
/** 이 몸짓을 하는 동안은 헥헥거리지 않는다 */
export const QUIET = new Set(['yawn', 'shake', 'scratch', 'nose', 'joy', 'spin', 'wriggle', 'loose', 'refuse', 'sniff', 'puzzled']);
export { during, step, mix, clamp };
