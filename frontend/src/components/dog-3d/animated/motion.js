// 강아지 뼈대를 움직인다: 숨쉬기·꼬리는 항상, 걷기·바닥 핥기는 시켰을 때만.
// 좌표: 앞 = +Z, 위 = +Y, 강아지의 왼쪽 = +X. X축으로 +회전하면 앞쪽이 아래로 내려간다.
import * as THREE from 'three';
import { ACTS, blink, pant, Pose, QUIET } from './acts.js';
import { DROOP } from './ears.js';
import { RUN_DUTY, RUN_EASE, RUN_PHASE, RUN_SHIFT, runPose, runReach, runTime, STEP_EASE } from './running.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), Y = V(0, 1, 0), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _a = V(), _b = V(), _c = V();

const MOUTH_LOW = 0.02346;   // 기본 모형이 핥을 때 입의 높이(m)
export const TIMES = { lick: 8, walk: 10 };          // 버튼을 누르면 이만큼(초) 되풀이하고 다시 서 있는다
const WALK_PHASE = { hL: 0, fL: 0.25, hR: 0.5, fR: 0.75 };   // 걸을 때 발이 땅에 닿는 차례: 왼뒤 → 왼앞 → 오른뒤 → 오른앞
const HIP = 0.217;                                     // 보통 강아지의 엉덩관절 높이(m)
const CUT = 0.4;                                        // 끊긴 몸짓을 푸는 시간(초)
const JAW_SHUT = -11.5;                                // 원래 모형은 입을 벌리고 있어서 다물게 하는 각도

// 꼬리 흔드는 모양: [좌우 폭, 위아래 폭, 두 움직임의 어긋남, 들어 올림(+뒤로 눕힘), 빠르기, 시간]
const WAGS = [
  [31, 3, 0, 0, 1.1, 6.8],                            // 좌우
  [25, 16, 0, 4, 1.15, 5.6],                          // 대각선(오른쪽 위 ↔ 왼쪽 아래)
  [33, 5, 0.25, -9, 1.3, 5.2],                        // 위로 세우고 신나게 좌우
  [25, 16, 0.5, 4, 1.15, 5.6],                        // 반대 대각선
  [24, 19, 0.25, 6, 1.0, 5.2],                        // 빙글빙글
  [8, 18, 0.0, 6, 0.95, 4.8],                         // 위아래로
  [15, 6, 0.1, 9, 0.8, 4.4],                          // 살랑살랑
];

// 사용자가 강아지를 돌리거나 확대·축소할 때 귀와 꼬리가 늦게 따라오는 정도.
// perTurn = 1초에 1도 돌 때 밀리는 각도, perZoom = 확대 빠르기 1마다 들리는 각도, max = 빨라질수록 다가가는 각도(출렁이는 순간에는 1.3배까지 간다)
// stiff = 제자리로 당기는 힘(크면 빨리 출렁), damp = 가라앉히는 힘(크면 덜 출렁)
export const SWAY = {
  earSide: { perTurn: 0.11, max: 15 },                // 귀 좌우
  earFront: { perTurn: 0.07, max: 10 },               // 귀 앞뒤(왼쪽과 오른쪽이 반대로)
  earLift: { perZoom: 3.5, max: 6 },                  // 확대·축소할 때 귀 위아래
  earInward: 5,                                       // 귀가 머리 쪽으로 기울 수 있는 최대 각도. 더 크면 머리를 뚫는다
  earLeast: 0.35,                                     // 선 귀도 늘어진 귀의 이만큼은 흔들린다
  earSpring: { stiff: 190, damp: 11 },
  tailSide: { perTurn: 0.16, max: 26 },               // 꼬리 좌우(네 마디를 더한 각도)
  tailLift: { perZoom: 4, max: 7 },                   // 확대·축소할 때 꼬리 위아래
  tailSpring: { stiff: 95, damp: 7.5 },
  tailShare: [0.30, 0.28, 0.24, 0.18],                // 꼬리 마디마다 나눠 갖는 몫
};
const held = (rate, per, max) => max * Math.tanh(rate * per / max);   // 느리면 빠르기만큼, 빨라질수록 max에 가까워진다
// along을 위로, side를 옆으로 두는 방향
const frame = (along, side) => { const y = along.clone(), z = V(0, 0, 0).crossVectors(side, y).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(y, z), y, z)); };
// 용수철 한 걸음. s = [지금 각도, 빠르기]
const spring = (s, goal, { stiff, damp }, dt) => { for (let k = 0, h = dt / 4; k < 4; k++) { s[1] += ((goal - s[0]) * stiff - s[1] * damp) * h; s[0] += s[1] * h; } return s[0]; };

// 동작이 어디까지 왔는지를 정하는 값들. 치수로 정해지는 값은 뺀다
const PROGRESS = ['time', 'walk', 'lick', 'action', 'left', 'stride', 'lickT', 'wag', 'travel', 'breathPhase', 'wagI', 'wagT', 'wagNow', 'earLag', 'earVel', 'lastPitch', 'earSide', 'earFront', 'tailSide', 'tailLift', 'late', 'actT', 'acting', 'breathing', 'bow', 'run', 'glided'];

export class Motion {
  constructor(bones, scale = 1) {
    this.jawShut = JAW_SHUT; this.wagScale = 1; this.nod = 0;   // 품종마다 다르다(dog.js의 breed)
          // bones: 관절 표 [{name, parent, at:[x,y,z]}] (m, 기본 자세). scale: 전체 크기, 걸음 폭 같은 길이에 곱한다
    this.names = bones.map(b => b.name); this.rest = {}; this.b = {}; this.root = new THREE.Group(); this.bend = 1; this.dip = 0;
    for (const b of bones) { this.b[b.name] = new THREE.Object3D(); (b.parent ? this.b[b.parent] : this.root).add(this.b[b.name]); }
    this.resize(bones, scale);
    this.now = new Float32Array(bones.length * 12); this.late = new Float32Array(bones.length * 12); this.first = true;
    this.time = 0; this.walk = 0; this.lick = 0; this.action = null; this.left = 0; this.stride = 0; this.lickT = 0; this.wag = 0; this.travel = 0;
    this.breath = 0; this.breathPhase = 0; this.low = 0; this.tongue = 0; this.curl = 0; this.earLag = [0, 0]; this.earVel = [0, 0]; this.earSwing = 1; this.earGather = [0, 0]; this.earHang = 0; this.earHung = 0; this.earSize = 1; this.earSized = 1; this.lastPitch = 0; this.paws = [V(), V(), V(), V()];
    this.calmSway();
    this.pose = new Pose(); this.acting = null; this.actT = 0; this.toward = 1; this.facing = 0;             // 하고 있는 몸짓(acts.js)과 시작한 뒤의 시간
    this.extra = null;                                                      // 놀 때 자세를 더하는 함수(play.js)
    this.eases = false; this.cut = null;                                     // 몸짓이 도중에 끊기면 뚝 멈추지 않고 서서히 풀지, 풀고 있는 몸짓 { name, t, k }
    this.beside = null;                                                     // 입은 옷을 긁는 뒷발이 비켜 가게 재는 것(../clothes/beside.js)
    this.aside = [0, 0]; this.aside.fresh = true; this.dt = 0;               // 긁는 발과 발목이 옷을 비킨 길이(m), 새로 긁기 시작했는지
    this.over = null;                                                       // 다 만든 자세를 통째로 눕히거나 굴리는 함수(../walk/romp.js)
    this.panting = false; this.breathing = 0; this.holding = false;          // 헥헥거릴지, 그 정도, 입에 물건을 물었는지
    this.bow = 0; this.wantBow = false;                                      // 물건을 물려고 고개를 숙인 정도
    this.dive = 0;                                                           // 음식을 먹으려고 고개를 숙인 정도(0~1). meal.js가 매 장면 정한다
    this.run = 0; this.wantRun = false; this.pace = 0; this.dash = 0; this.steer = 0; this.glide = this.glided = 1; this.sweep = this.push = 0; this.roams = this.isGroundStill = false;                       // 달리는 정도, 나아가는 빠르기(m/s), 힘껏 달리는 정도, 도는 빠르기(라디안/초), 발을 내딛는 만큼 몸이 나아가는 정도, 들판에 나갔는지
    this.at = { x: 0, z: 0, yaw: 0 }; this.away = new THREE.Matrix4();       // 받침 가운데에서 옮겨 간 자리와 보는 방향
    this.own = new Float32Array(this.now.length); this.lids = 0; this.lift = 0; this.reachZ = 0;
    this.wagI = 0; this.wagT = 0; this.wagNow = [...WAGS[0]];
  }
  // 치수가 바뀌면 관절 자리만 다시 놓는다(하던 동작은 이어진다). mouth: 바닥에 닿아야 하는 입의 자리
  resize(bones, scale, legs = 1, mouth = null) {
    this.scale = scale; this.legs = legs; this.first = true;
    for (const b of bones) { const at = this.rest[b.name] = V(...b.at), o = this.b[b.name]; o.position.copy(at); if (b.parent) o.position.sub(this.rest[b.parent]); }
    if (mouth) { this.mouth = V(...mouth); this.reachFloor(this.mouth); }
  }
  // 바닥 핥기: 다리·목 길이가 달라져도 입이 바닥 가까이 오게 목을 굽히는 정도를 찾는다
  reachFloor(mouth) {
    const goal = MOUTH_LOW * this.scale, B = this.b, at = () => {
      for (const n of this.names) B[n].quaternion.identity(); this.lickPose(1); this.root.updateMatrixWorld(true);
      _a.copy(mouth).sub(this.rest.head).applyMatrix4(B.head.matrixWorld); this.reachZ = _a.z; return _a.y;
    };
    const find = (key, a, b) => { for (let i = 0; i < 18; i++) { this[key] = (a + b) / 2; if (at() > goal) a = this[key]; else b = this[key]; } };
    this.dip = 0; find('bend', 0.6, 1.4); if (at() > goal + 0.001) find('dip', 0, 0.12);
  }
  /** 입이 바닥에서 height(m) 위에 오게 숙이는 정도(low, 0~1)와, 그때 입이 몸 가운데에서 앞으로 나간 거리(z) */
  lowFor(height) {
    const at = (l) => { for (const n of this.names) this.b[n].quaternion.identity(); this.lickPose(l); this.root.updateMatrixWorld(true); return _a.copy(this.mouth).sub(this.rest.head).applyMatrix4(this.b.head.matrixWorld); };
    let a = 0, b = 1; for (let i = 0; i < 12; i++) { const l = (a + b) / 2; if (at(l).y > height) a = l; else b = l; }
    return { low: b, z: at(b).z };
  }
  lickPose(l) {
    const B = this.b, R = this.rest, m = this.scale, d = D2R * l, turn = (n, x) => B[n].quaternion.setFromAxisAngle(X, x * d);
    B.pelvis.position.set(0, R.pelvis.y - (0.006 + this.dip * 0.4) * l * m, R.pelvis.z - 0.008 * l * m);
    turn('pelvis', this.tilt(0)); turn('spine', this.tilt(1)); turn('chest', this.tilt(2)); turn('neck1', this.tilt(3)); turn('neck2', this.tilt(4)); turn('head', this.tilt(5));
  }
  tilt(i) { const k = this.bend, d = this.dip * 90; return [3 + d, 9 * k + d, 10 * k + d, 43 * k, 37 * k, -44 - 99 * (k - 1) - 3 * d][i]; }   // 핥을 때 마디마다 굽히는 각도. 머리가 바닥을 보는 각도는 그대로 둔다
  calmSway() { this.turn = 0; this.grow = 0; this.earSide = [[0, 0], [0, 0]]; this.earFront = [0, 0]; this.tailSide = [0, 0]; this.tailLift = [0, 0]; }
  // 사용자가 돌리고 확대하는 빠르기. 매 장면 update 전에 부른다. turn = 도/초(왼쪽 +), grow = 초당 배율의 로그
  nudge(turn, grow) { this.turn = turn; this.grow = grow; }
  // 움직임을 거치지 않고 그 자세로 바로 옮겨, 뼈마다의 행렬을 돌려준다. 옷이 자세마다 몸 밖에 있는지 미리 볼 때 쓴다(clothes/moves.js)
  poseAt({ walk = 0, lick = 0, stride = 0 }) { Object.assign(this, { walk, lick, stride, first: true }); this.update(0); return this.now.slice(); }
  // 앞다리 왼쪽·오른쪽, 뒷다리 왼쪽·오른쪽의 윗마디가 앞뒤로 돈 각도(라디안, 앞으로 뻗으면 -)
  swings() { return ['upperL', 'upperR', 'thighL', 'thighR'].map(n => { const o = this.names.indexOf(n) * 12; return Math.atan2(this.own[o + 9], this.own[o + 10]); }); }
  // 지금 자세를 적어 둔다. 돌려받은 함수를 부르면 그 자세에서 이어서 움직인다
  keep() { const kept = structuredClone(Object.fromEntries(PROGRESS.map(k => [k, this[k]]))); return () => Object.assign(this, structuredClone(kept)); }
  /** 몸짓(ACTS)은 저절로 끝나므로 버튼으로 켜고 끄는 동작(action)으로 치지 않는다 */
  play(name) { const act = ACTS[name]; this.action = act ? null : name; this.left = TIMES[this.action] ?? 0; if (act) { this.acting = name; this.actT = 0; } if (name === 'lick' && this.lick < 0.05) this.lickT = 0; }

  update(dt) {
    this.dt = dt = Math.min(dt, 0.1); this.time += dt; const B = this.b, R = this.rest, m = this.scale;
    if (this.action) { this.left -= dt; if (this.left <= 0) this.action = null; }
    const to = (v, on, sec) => clamp(v + (on ? dt : -dt) / sec);
    this.walk = to(this.walk, this.action === 'walk' && this.lick < 0.25, this.roams ? STEP_EASE : 0.7); this.lick = to(this.lick, this.action === 'lick' && this.walk < 0.25, 1.15);
    this.bow = to(this.bow, this.wantBow, 0.34); this.run = to(this.run, this.wantRun && this.action === 'walk', RUN_EASE);
    const w = step(0, 1, this.walk), licking = step(0, 1, this.lick), l = this.low = Math.max(licking, step(0, 1, this.bow), this.dive), g = step(0, 1, this.run), t = this.time;   // low = 핥으려고 숙인 정도(0~1)
    for (const n of this.names) B[n].quaternion.identity();
    const P = this.pose; P.reset(); P.legs = R.thighL.y / m / HIP; P.lids = blink(t) * (1 - licking);
    if (this.acting) { this.actT += dt; const act = ACTS[this.acting]; if (this.actT < act.seconds) act.run(P, this.actT, this.toward, this.facing); else this.acting = null; }
    if (this.eases) this.easeOut(P, dt);
    this.extra?.(P, dt);
    const hush = !this.panting || QUIET.has(this.acting) || this.action === 'lick' || this.wantBow || this.holding; this.breathing = clamp(this.breathing + (hush ? -dt / 0.22 : dt / 0.5)); if (this.breathing > 0) pant(P, t, step(0, 1, this.breathing));
    this.lids = clamp(P.lids); this.lift = P.lift * m; if (P.sit > 0) this.sitDown(P); if (P.rear > 0) this.rearUp(P);
    const rot = (n, x, y = 0, z = 0) => { const more = P.turns[n]; if (more) { x += more[0]; y += more[1]; z += more[2]; } B[n].quaternion.setFromEuler(new THREE.Euler(x * D2R, y * D2R, z * D2R, 'YXZ')); };

    // 숨쉬기: 들이쉴 때는 빠르게, 내쉴 때는 천천히
    this.breathPhase = (this.breathPhase + dt * mix(0.40, 0.85, w)) % 1; const bp = this.breathPhase;
    const br = this.breath = bp < 0.42 ? step(0, 0.42, bp) : 1 - step(0.42, 0.95, bp);

    // 꼬리: 모양을 바꿔 가며 계속
    this.wagT += dt; if (this.wagT > this.wagNow[5]) { this.wagT = 0; this.wagI = (this.wagI + 1) % WAGS.length; }
    for (let i = 0; i < 6; i++) this.wagNow[i] += (WAGS[this.wagI][i] - this.wagNow[i]) * (i === 5 ? 1 : 1 - Math.exp(-dt * 3.2));
    const [wa, wb, wo, wl, wf] = this.wagNow; this.wag += dt * wf * mix(1, 0.85, w) * (1 + 0.9 * P.excited); const calm = mix(1, 0.72, Math.max(w, l * 0.5)) * this.wagScale * P.calm;
    const pull = spring(this.tailSide, held(this.turn, SWAY.tailSide.perTurn, SWAY.tailSide.max), SWAY.tailSpring, dt), lift = spring(this.tailLift, held(this.grow, SWAY.tailLift.perZoom, SWAY.tailLift.max), SWAY.tailSpring, dt);
    for (let i = 0; i < 4; i++) {
      const ph = TAU * this.wag - i * 0.62, k = [0.60, 0.44, 0.30, 0.22][i] * calm, side = wa * k * Math.sin(ph) - pull * SWAY.tailShare[i] + P.whip * [0.3, 0.34, 0.36, 0.3][i], up = lift * SWAY.tailShare[i] + wb * k * Math.sin(ph + TAU * wo) - wl * [0.6, 0.3, 0.1, 0][i] - P.tuck * [34, 14, 6, 0][i] + P.stream * [0.8, 0.5, 0.4, 0.3][i];
      const d = _a.copy(R['tail' + Math.min(3, i + 1)]).sub(R['tail' + Math.min(2, i)]).normalize();          // 이 마디가 뻗은 방향
      _q.setFromAxisAngle(_b.crossVectors(X, d).normalize(), side * D2R); _p.setFromAxisAngle(X, up * D2R); B['tail' + i].quaternion.copy(_q).multiply(_p);
    }
    const hip = Math.sin(TAU * this.wag - 0.5) * wa / 42 * 1.8 * calm;                                        // 엉덩이도 따라 씰룩

    // 걷기: 네 발이 차례로 (왼뒤 → 왼앞 → 오른뒤 → 오른앞)
    const pivot = clamp(Math.abs(this.steer) / 3) * (1 - clamp(this.glided)), T = mix(mix(0.70, 0.46, pivot), runTime(P.legs, this.dash), g), duty = mix(0.63, RUN_DUTY, g), far = mix(0.062, runReach(this.dash), g) * m * this.legs; this.pace = w * 2 * far / (duty * T); if (w > 0) this.stride = (this.stride + dt / T) % 1; else this.stride = 0.12;
    this.travel += dt * this.pace; this.glided += (this.glide - this.glided) * (1 - Math.exp(-dt / 0.06)); const reach = far * Math.max(this.glided, 0.05); this.sweep = clamp(this.steer * duty * T, -1.1, 1.1) * w;   // 디딘 발은 몸이 돌아도 땅에 그대로 있다
    const s = this.stride, S1 = Math.sin(TAU * s), S2 = Math.sin(2 * TAU * s + 0.6);
    // 핥기: 혀가 나왔다 들어가는 박자. 다섯 번 핥고 잠깐 쉰다
    if (licking > 0.75) this.lickT += dt; const beat = this.lickT * 2.15, inSet = beat % 6.2, lc = inSet < 5 ? inSet % 1 : 0;
    const out = licking > 0.75 && inSet < 5 ? (lc < 0.38 ? step(0, 0.38, lc) : 1 - step(0.46, 0.92, lc)) : 0; this.tongue = Math.max(out * step(0.75, 0.95, licking), P.tongue); this.curl = P.tongue > out ? P.curl ?? 0.2 : lc;
    const nod = Math.sin(2 * TAU * s + 0.2) * (1 - g) * (1 + 0.25 * Math.sin(t * 1.3));   // 앞발이 닿을 때마다 고개를 끄덕인다
    if (w > 0) runPose(P, g, s, (R.upperL.z - R.thighL.z) / m, this.steer * w, this.push);
    const look = Math.sin(t * 0.55) * 3.2 * (1 - w) * (1 - l) + Math.sin(this.lickT * 0.9) * 7 * l, idle = Math.sin(t * 0.37 + 1) * 1.6 * (1 - l);

    B.pelvis.position.set((Math.sin(TAU * s + 0.4) * 0.0062 * w * (1 - g) + hip * 0.0006 + P.x) * m, R.pelvis.y + (P.y + P.lift - 0.0095 * w + S2 * 0.0042 * w * (1 - g) - (0.006 + this.dip * 0.4) * l + br * 0.0006) * m, R.pelvis.z + (P.z - 0.008 * l) * m);
    rot('pelvis', this.tilt(0) * l, 5.2 * S1 * w * (1 - g) + hip, 4.6 * Math.sin(TAU * s + 1.2) * w * (1 - g) + hip * 0.5);
    rot('spine', this.tilt(1) * l - 0.3 * br, -4.4 * S1 * w * (1 - g) - hip * 0.6, -3.4 * Math.sin(TAU * s + 1.2) * w * (1 - g) - hip * 0.3);
    rot('chest', this.tilt(2) * l - 0.4 * br, -4.0 * Math.sin(TAU * s - 0.5) * w * (1 - g) - hip * 0.4, -4.2 * Math.sin(TAU * s + 0.7) * w * (1 - g));
    const lap = out * l;
    rot('neck1', this.tilt(3) * l + 5 * w + nod * 3.2 * w - 0.7 * br + idle * 0.4, look * 0.3 + 2.4 * Math.sin(TAU * s - 1.0) * w * (1 - g), 0);
    rot('neck2', this.tilt(4) * l + 3 * w + nod * 1.6 * w - 0.5 * br + idle * 0.3 + 3 * lap, look * 0.35, 0);
    rot('head', this.tilt(5) * l + this.nod * (1 - l) - 6 * w - nod * 3.4 * w + 1.1 * br + idle * 0.3 - 5 * lap, look * 0.35 + 1.2 * S1 * w * (1 - g), look * 0.25 + 2.2 * Math.sin(TAU * s + 2.2) * w * (1 - g));
    rot('jaw', this.jawShut + (13 * (0.25 + 0.75 * step(0.0, 0.5, out)) * (inSet < 5 && licking > 0.7 ? 1 : 0)) * step(0.7, 0.9, licking) + P.jaw);
    if (P.sit > 0) this.holdShoulders(P); if (P.rear > 0) this.holdHips(P);

    this.root.updateMatrixWorld(true);
    // 귀: 고개를 숙이면 중력 쪽으로 늘어지고, 움직임보다 조금 늦게 따라온다
    B.head.getWorldQuaternion(_q); const fwd = _a.set(0, 0, 1).applyQuaternion(_q), pitch = -Math.asin(clamp(fwd.y, -1, 1)) / D2R, vp = clamp((pitch - this.lastPitch) / Math.max(dt, 1e-3), -300, 300); this.lastPitch = pitch;
    const loose = Math.max(this.earSwing, SWAY.earLeast), push = held(this.turn, SWAY.earSide.perTurn, SWAY.earSide.max), flap = held(Math.abs(this.grow), SWAY.earLift.perZoom, SWAY.earLift.max), front = spring(this.earFront, held(this.turn, SWAY.earFront.perTurn, SWAY.earFront.max), SWAY.earSpring, dt);
    const slow = 1 - Math.exp(-dt / 0.12); this.earHung += (this.earHang - this.earHung) * slow; this.earSized += (this.earSize - this.earSized) * slow;   // 미용한 귀가 머리 쪽으로 붙는 각도와 접힌 크기(groom/salon.js)
    ['earL', 'earR'].forEach((n, i) => {
      const g = -0.80 * Math.max(0, pitch) + nod * 7 * w - P.stream * 1.6, sub = 4, h = dt / sub; for (let k = 0; k < sub; k++) { this.earVel[i] += ((g - this.earLag[i]) * 190 - this.earVel[i] * 13 - vp * 2.2) * h; this.earLag[i] += this.earVel[i] * h; }
      const e = clamp(this.earLag[i], -75, 25) * this.earSwing;   // 선 귀는 고개를 숙여도 거의 처지지 않는다
       const out = i ? -1 : 1;
      const fling = P.flap[i] * loose, lean = fling + Math.max(out * spring(this.earSide[i], out * flap - push, SWAY.earSpring, dt) * loose, -SWAY.earInward);   // 바깥쪽이 +
      const most = this.earGather[i], tuck = most * step(0, DROOP, -e);   // 고개를 숙인 만큼 얼굴 쪽으로 모은다(ears.js)
      rot(n, e - out * front * loose, 0, out * (1.5 * S2 * w + (most ? 0 : Math.abs(e) * 0.08) - tuck + lean - this.earHung)); B[n].scale.setScalar(this.earSized); B[n].updateMatrixWorld(true);
    });

    const lead = f => mix(WALK_PHASE[f], RUN_PHASE[f], g);   // 그 발이 땅에 닿는 때
    ['L', 'R'].forEach((k, i) => { this.leg(k, true, (s - lead('f' + k) + 1) % 1, duty, reach, w, l, this.paws[i], g); this.leg(k, false, (s - lead('h' + k) + 1) % 1, duty, reach, w, l, this.paws[2 + i], g); });

    // 서 있는 자리로 옮긴다. 자세는 늘 받침 가운데에서 앞을 보고 만든다
    const { x: ax, z: az, yaw: heading } = this.at, yaw = heading + P.spin * TAU, cy = Math.cos(yaw), sy = Math.sin(yaw);
    // 뼈마다 "처음 자세 → 지금 자세" 행렬. late는 조금 늦게 따라와서 긴 털이 출렁이게 한다
    const f = this.first ? 1 : 1 - Math.exp(-dt / 0.07); this.first = false;
    this.names.forEach((n, i) => {
      const e = B[n].matrixWorld.elements, r = R[n], o = i * 12;
      for (let j = 0; j < 3; j++) { this.now[o + j * 4] = e[j]; this.now[o + j * 4 + 1] = e[4 + j]; this.now[o + j * 4 + 2] = e[8 + j]; this.now[o + j * 4 + 3] = e[12 + j] - e[j] * r.x - e[4 + j] * r.y - e[8 + j] * r.z; }
      for (let j = 0; j < 12; j++) this.own[o + j] = this.now[o + j];
      if (yaw || ax || az) { for (let j = 0; j < 4; j++) { const X = this.now[o + j], Z = this.now[o + 8 + j]; this.now[o + j] = cy * X + sy * Z; this.now[o + 8 + j] = cy * Z - sy * X; } this.now[o + 3] += ax; this.now[o + 11] += az; }
    });
    this.over?.(this.now);
    for (let j = 0; j < this.now.length; j++) this.late[j] += (this.now[j] - this.late[j]) * f;
  }

  /** 도중에 끊긴 몸짓을 짧은 시간 동안 조금씩 줄이며 이어서 한다. P에는 아직 몸짓만 들어 있을 때 부른다 */
  easeOut(P, dt) {
    if (this.acting) { this.cut = { name: this.acting, t: this.actT, k: 1 }; return; }
    const c = this.cut; if (!c) return; c.t += dt; c.k -= dt / CUT; if (c.k <= 0 || c.t >= ACTS[c.name].seconds) { this.cut = null; return; }
    const { lids } = P; ACTS[c.name].run(P, c.t, this.toward, this.facing); P.fade(step(0, 1, c.k), lids);
  }
  /** 앉은 만큼 엉덩이를 내리고 뒷다리를 접는다. 엉덩이가 내려가는 높이로 등이 서는 각도를 정해서 다리가 짧은 강아지도 앉는다 */
  sitDown(P) {
    const R = this.rest, k = P.sit, m = this.scale, hip = R.thighL, front = R.upperL, L = Math.hypot(front.z - hip.z, front.y - hip.y), base = Math.asin(clamp((hip.y - front.y) / L, -0.5, 0.5));
    const drop = hip.y - Math.max(hip.y * 0.40, 0.062 * m), lean = (Math.asin(clamp((drop + L * Math.sin(-base) * 0) / L, 0, 0.80))) / D2R; this.lean = lean;
    P.turn('pelvis', -1.12 * lean * k); P.turn('spine', 0.16 * lean * k); P.turn('chest', 0.12 * lean * k); P.turn('neck1', 0.34 * lean * k); P.turn('neck2', 0.24 * lean * k); P.turn('head', 0.24 * lean * k);
    const a = lean * D2R, hipZ = front.z - L * Math.cos(a), move = (hipZ - hip.z) / m + 0.066, up = Math.sin(Math.PI * k) * 0.006;
    for (const f of ['hL', 'hR']) { const q = P.feet[f]; q.z += move * k; q.y += up; q.x += (f === 'hL' ? 0.018 : -0.018) * k; q.tilt -= 74 * k; q.flat = k; }
    P.calm *= 1 - 0.35 * k;
    this.liftTail(P, 1.5 * k);
  }
  /** 등을 세우면 늘어진 꼬리가 바닥이나 다리 사이로 들어가므로 뒤로 들어 올린다. 이미 선 꼬리는 그대로 둔다 */
  liftTail(P, k) { P.tuck -= clamp(0.45 - _a.copy(this.rest.tail3).sub(this.rest.tail0).normalize().y) * k; }
  /** 앉을 때 앞다리 위쪽이 앞발 위에 그대로 있게 몸을 옮긴다 */
  holdShoulders(P) {
    const B = this.b, R = this.rest; this.root.updateMatrixWorld(true); _a.copy(R.upperL).sub(R.scapL).applyMatrix4(B.scapL.matrixWorld); _b.copy(R.upperR).sub(R.scapR).applyMatrix4(B.scapR.matrixWorld); _a.add(_b).multiplyScalar(0.5);
    B.pelvis.position.y += (R.upperL.y - _a.y) * P.sit; B.pelvis.position.z += (R.upperL.z - 0.012 * this.scale - _a.z) * P.sit;
  }

  /** 뒷발로 일어선다: 등을 세우고, 고개는 앞(사람)을 올려다보게 되돌린다 */
  rearUp(P) {
    const k = P.rear, R = this.rest; P.turn('pelvis', -56 * k); P.turn('spine', 5 * k); P.turn('chest', 3 * k); P.turn('neck1', 8 * k); P.turn('neck2', 14 * k); P.turn('head', 18 * k);
    this.liftTail(P, 1.9 * k);   // 그대로 두면 다리 사이로 들어간다
    P.y -= 0.20 * R.thighL.y / this.scale * k; for (const f of ['hL', 'hR']) P.feet[f].z += 0.16 * (R.upperL.z - R.thighL.z) / this.scale * k;
  }
  /** 일어설 때 엉덩이가 뒷발 위에 그대로 있게 몸을 옮긴다 */
  holdHips(P) {
    const B = this.b, R = this.rest, m = this.scale; this.root.updateMatrixWorld(true); B.thighL.getWorldPosition(_a).add(B.thighR.getWorldPosition(_b)).multiplyScalar(0.5);
    B.pelvis.position.y += (R.thighL.y + (P.y + P.lift + 0.006) * m - _a.y) * P.rear; B.pelvis.position.z += (R.thighL.z + (P.z + 0.004) * m - _a.z) * P.rear;
  }

  // 발 자리를 먼저 정하고, 그 자리에 닿게 관절을 굽힌다(역운동학)
  leg(k, front, u, duty, reach, w, l, paw, g = 0) {
    const B = this.b, R = this.rest, [n1, n2, n3, n4] = front ? ['upper', 'fore', 'fmeta', 'fpaw'] : ['thigh', 'shin', 'hmeta', 'hpaw'];
    const swing = clamp((u - duty) / (1 - duty)), around = this.sweep * (u < duty ? 0.5 - u / duty : swing * swing * (3 - 2 * swing) - 0.5);
    let z, y = 0, tilt, toe;                                    // tilt: 발등이 기우는 각도, toe: 발가락 각도
    if (u < duty) { const a = u / duty, h = step(0.62, 1, a); z = mix(reach, -reach, a); tilt = h * (front ? 26 : 24) - (1 - step(0, 0.25, a)) * 6; toe = h * 16; y = h * 0.004; }
    else {
      const a = (u - duty) / (1 - duty), push = -2 * reach * (1 - duty) / duty, b = a * a, c = b * a; z = -reach * (2 * c - 3 * b + 1) + reach * (3 * b - 2 * c) + push * (c - 2 * b + a) + push * (c - b);   // 땅을 떠나고 닿을 때의 빠르기가 디딘 발과 같아서 걸음이 끊기지 않는다
      y = mix(0.004, 0, a) + (front ? mix(0.031, 0.062 * this.pose.legs, g) : mix(0.024, 0.058 * this.pose.legs, g)) * Math.pow(Math.sin(Math.PI * Math.pow(a, 0.82)), 1.25);
      tilt = front ? mix(26, -6, step(0.35, 0.95, a)) + 64 * Math.sin(Math.PI * clamp(a * 1.2)) ** 1.2 : mix(24, -6, step(0.3, 0.95, a)) + 30 * Math.sin(Math.PI * clamp(a * 1.25)) ** 1.2; toe = mix(16, -8, step(0.1, 0.8, a)) + 46 * Math.sin(Math.PI * clamp(a * 1.25)) * (front ? 1 : 0.75);
    }
    z = (z + (front ? RUN_SHIFT.front : RUN_SHIFT.hind) * reach * g) * w; y *= w * this.scale; tilt *= w; toe *= w; const more = this.pose.feet[(front ? 'f' : 'h') + k], M = this.scale; tilt += more.tilt; toe += more.toe;
    if (front) { B['scap' + k].quaternion.setFromAxisAngle(X, (-z / reach * mix(11, 15, g) - 6 * l - 16 * more.reach) * D2R); B['scap' + k].updateMatrixWorld(true); }
    const F = _c.copy(R[n4 + k]); F.z += z + more.z * M; F.y += y + (more.y + this.pose.lift) * M; F.x += more.x * M;
    if (around) F.applyAxisAngle(Y, around);
    const S = B[n1 + k].getWorldPosition(V()); if (more.reach > 0) { const long = R[n1 + k].distanceTo(R[n2 + k]) + R[n2 + k].distanceTo(R[n3 + k]) + R[n3 + k].distanceTo(R[n4 + k]); F.lerp(_b.set(S.x * 0.92 + more.x * M, S.y + more.up * long, S.z + more.ahead * long), more.reach); }
    const qt = new THREE.Quaternion().setFromAxisAngle(Y, around).multiply(_q.setFromAxisAngle(X, tilt * D2R)), mid = V().copy(R[n3 + k]).sub(R[n4 + k]).applyQuaternion(qt).add(F), scratching = !front && k === 'L' ? this.pose.scratch : 0;
    if (scratching > 0) this.toNeck(scratching, F, mid, qt); else if (!front && k === 'L') this.aside.fresh = true; paw.copy(F);
    const l1 = R[n1 + k].distanceTo(R[n2 + k]), l2 = R[n2 + k].distanceTo(R[n3 + k]), d = V().copy(mid).sub(S), len = Math.min(d.length(), (l1 + l2) * 0.9995); d.normalize();
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), rear = this.pose.rear, pole = V((front ? 0.3 * rear : 0.35 * this.pose.sit + 0.35 * scratching + 0.3 * rear) * (k === 'L' ? 1 : -1), 0, front ? -1 : 1);
    if (scratching > 0) pole.lerp(_b.crossVectors(d, X).setX(0.2), scratching);   // 긁을 때는 다리가 위로 향하므로 무릎도 위로 굽는다. 앞으로 굽히면 무릎이 거꾸로 꺾인다
    if (front && rear > 0) pole.applyQuaternion(B.chest.getWorldQuaternion(_q));   // 팔꿈치는 가슴의 뒤쪽(일어서면 아래쪽)으로만 굽는다
     pole.addScaledVector(d, -pole.dot(d)).normalize();
    const knee = V().copy(S).addScaledVector(d, a).addScaledVector(pole, h), end = V().copy(S).addScaledVector(d, len);
    const aim = (n, child, from, to) => {
      const was = V().copy(R[child + k]).sub(R[n + k]).normalize(), is = V().copy(to).sub(from).normalize(), q = new THREE.Quaternion().setFromUnitVectors(was, is);
      if (scratching > 0) q.slerp(frame(is, V().crossVectors(pole, d)).multiply(frame(was, X).invert()), scratching);   // 다리가 위로 향하면 무릎이 접히는 방향까지 맞춘다. 안 맞추면 허벅지가 비틀린다
      B[n + k].quaternion.copy(B[n + k].parent.getWorldQuaternion(_q).invert()).multiply(q); B[n + k].updateMatrixWorld(true);
    };
    aim(n1, n2, S, knee); aim(n2, n3, knee, end);
    B[n3 + k].quaternion.copy(B[n2 + k].getWorldQuaternion(_q).invert()).multiply(qt); B[n3 + k].updateMatrixWorld(true);
    _p.setFromAxisAngle(Y, around).multiply(_q.setFromAxisAngle(X, toe * D2R)); if (scratching > 0) _p.slerp(qt, scratching); B[n4 + k].quaternion.copy(B[n3 + k].getWorldQuaternion(_q).invert()).multiply(_p); B[n4 + k].updateMatrixWorld(true);
  }

  /** 긁는 뒷발을 목 옆으로 가져간다. 닿지 않으면 닿는 데까지만 뻗는다 */
  toNeck(k, F, mid, qt) {
    const B = this.b, R = this.rest, m = this.scale, hip = B.thighL.getWorldPosition(V()), bone = V().copy(R.hmetaL).sub(R.hpawL), long = bone.length(), l = (R.thighL.distanceTo(R.shinL) + R.shinL.distanceTo(R.hmetaL)) * 0.97;
    const goal = V(0.052 * m, -0.012 * m, 0.004 * m).applyMatrix4(B.neck2.matrixWorld), back = V().copy(hip).sub(goal).normalize(); back.x += 0.35; back.y -= 0.25; back.normalize();
    goal.addScaledVector(back, 0.006 * m); const knee = V().copy(goal).addScaledVector(back, long), d = V();
    const pull = () => { const far = d.copy(knee).sub(hip).length(); if (far > l) { d.multiplyScalar(l / far - 1); knee.add(d); goal.add(d); } };
    if (this.beside) this.dodge(goal, knee, pull);   // 긁는 박자마다 다시 재면 발이 옷의 굴곡을 따라 튀므로, 박자의 가운데에서 한 번만 잰다
    const beat = V().copy(back).multiplyScalar(0.016 * this.pose.scratchAt * m); if (this.beside) beat.projectOnPlane(_a.set(1, 0, 0).transformDirection(B.chest.matrixWorld)); goal.add(beat); knee.add(beat); pull();   // 옷 위에서는 옷을 따라 긁는다
    // 발등은 서 있을 때와 거의 반대로 서서, 한 번에 돌리면 조금만 비켜도 발바닥이 홱 뒤집힌다. 늘 같은 길(back)을 거쳐 돌린다
    const turned = new THREE.Quaternion().setFromUnitVectors(back, V().copy(knee).sub(goal).normalize()).multiply(_p.setFromUnitVectors(bone.normalize(), back));
    F.lerp(goal, k); qt.slerp(turned, k); mid.copy(R.hmetaL).sub(R.hpawL).applyQuaternion(qt).add(F);
  }

  /**
   * 옷을 입었으면 긁는 다리를 옷 바깥으로 비킨다. 비킨 만큼 다리가 안 닿으면 몸 쪽으로 당겼다가 다시 비킨다.
   * 긁는 박자마다 고개와 옷이 흔들려 재는 값이 오르내리므로, 비킨 길이(aside)는 얼른 늘리고 천천히 줄인다
   */
  dodge(goal, knee, pull) {
    const side = V(1, 0, 0).transformDirection(this.b.chest.matrixWorld), mid = V(), g = V().copy(goal), n = V().copy(knee), need = [0, 0], { aside, dt } = this; this.beside.follow(this); pull();
    const move = (i, p, by) => { need[i] += by; p.addScaledVector(side, by); };
    for (let i = 0; i < 4; i++) { move(0, goal, this.beside.push(goal, side)); move(1, knee, this.beside.push(knee, side)); const both = this.beside.push(mid.copy(goal).lerp(knee, 0.5), side); move(0, goal, both); move(1, knee, both); pull(); }
    need.forEach((to, i) => { aside[i] += (to - aside[i]) * (aside.fresh ? 1 : 1 - Math.exp(-dt * (to > aside[i] ? 18 : 0.8))); }); aside.fresh = false;
    goal.copy(g).addScaledVector(side, aside[0]); knee.copy(n).addScaledVector(side, aside[1]); pull();
  }
}
