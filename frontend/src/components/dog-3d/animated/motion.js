// 강아지 뼈대를 움직인다: 숨쉬기·꼬리는 항상, 걷기·바닥 핥기·몸털기는 시켰을 때만.
// 좌표: 앞 = +Z, 위 = +Y, 강아지의 왼쪽 = +X. X축으로 +회전하면 앞쪽이 아래로 내려간다.
import * as THREE from 'three';
import { DROOP } from './ears.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _a = V(), _b = V(), _c = V();

const MOUTH_LOW = 0.02346;   // 기본 모형이 핥을 때 입의 높이(m)
export const TIMES = { lick: 8, walk: 10, shake: 2.2 };         // 버튼을 누르면 이만큼(초) 되풀이하고 다시 서 있는다
const SHAKE = { rate: 4.2, ears: 420, pelvis: 2, spine: 3, chest: 4, neck: 3.5, head: 8 };   // 몸털기: 1초에 터는 횟수, 귀·꼬리를 흔드는 빠르기(도/초), 마디마다 좌우로 기우는 각도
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
// 용수철 한 걸음. s = [지금 각도, 빠르기]
const spring = (s, goal, { stiff, damp }, dt) => { for (let k = 0, h = dt / 4; k < 4; k++) { s[1] += ((goal - s[0]) * stiff - s[1] * damp) * h; s[0] += s[1] * h; } return s[0]; };

export class Motion {
  constructor(bones, scale = 1) {
    this.jawShut = JAW_SHUT; this.wagScale = 1; this.nod = 0;   // 품종마다 다르다(dog.js의 breed)
          // bones: 관절 표 [{name, parent, at:[x,y,z]}] (m, 기본 자세). scale: 전체 크기, 걸음 폭 같은 길이에 곱한다
    this.names = bones.map(b => b.name); this.rest = {}; this.b = {}; this.root = new THREE.Group(); this.bend = 1; this.dip = 0;
    for (const b of bones) { this.b[b.name] = new THREE.Object3D(); (b.parent ? this.b[b.parent] : this.root).add(this.b[b.name]); }
    this.resize(bones, scale);
    this.now = new Float32Array(bones.length * 12); this.late = new Float32Array(bones.length * 12); this.first = true;
    this.time = 0; this.walk = 0; this.lick = 0; this.shake = 0; this.shakeT = 0; this.action = null; this.left = 0; this.stride = 0; this.lickT = 0; this.wag = 0; this.travel = 0;
    this.breath = 0; this.breathPhase = 0; this.low = 0; this.tongue = 0; this.curl = 0; this.earLag = [0, 0]; this.earVel = [0, 0]; this.earSwing = 1; this.earGather = [0, 0]; this.lastPitch = 0; this.paws = [V(), V(), V(), V()];
    this.calmSway();
    this.wagI = 0; this.wagT = 0; this.wagNow = [...WAGS[0]];
  }
  // 치수가 바뀌면 관절 자리만 다시 놓는다(하던 동작은 이어진다). mouth: 바닥에 닿아야 하는 입의 자리
  resize(bones, scale, legs = 1, mouth = null) {
    this.scale = scale; this.legs = legs; this.first = true;
    for (const b of bones) { const at = this.rest[b.name] = V(...b.at), o = this.b[b.name]; o.position.copy(at); if (b.parent) o.position.sub(this.rest[b.parent]); }
    if (mouth) this.reachFloor(V(...mouth));
  }
  // 바닥 핥기: 다리·목 길이가 달라져도 입이 바닥 가까이 오게 목을 굽히는 정도를 찾는다
  reachFloor(mouth) {
    const goal = MOUTH_LOW * this.scale, B = this.b, at = () => {
      for (const n of this.names) B[n].quaternion.identity(); this.lickPose(1); this.root.updateMatrixWorld(true);
      return _a.copy(mouth).sub(this.rest.head).applyMatrix4(B.head.matrixWorld).y;
    };
    const find = (key, a, b) => { for (let i = 0; i < 18; i++) { this[key] = (a + b) / 2; if (at() > goal) a = this[key]; else b = this[key]; } };
    this.dip = 0; find('bend', 0.6, 1.4); if (at() > goal + 0.001) find('dip', 0, 0.12);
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
  swings() { return ['upperL', 'upperR', 'thighL', 'thighR'].map(n => { const o = this.names.indexOf(n) * 12; return Math.atan2(this.now[o + 9], this.now[o + 10]); }); }
  play(name) { this.action = name; this.left = name ? TIMES[name] : 0; if (name === 'lick' && this.lick < 0.05) this.lickT = 0; if (name === 'shake') this.shakeT = 0; }

  update(dt) {
    dt = Math.min(dt, 0.1); this.time += dt; const B = this.b, R = this.rest, m = this.scale;
    if (this.action) { this.left -= dt; if (this.left <= 0) this.action = null; }
    const to = (v, on, sec) => clamp(v + (on ? dt : -dt) / sec);
    this.walk = to(this.walk, this.action === 'walk' && this.lick < 0.25 && this.shake < 0.25, 0.7); this.lick = to(this.lick, this.action === 'lick' && this.walk < 0.25 && this.shake < 0.25, 1.15);
    this.shake = to(this.shake, this.action === 'shake' && this.walk < 0.25 && this.lick < 0.25, 0.35); this.shakeT += dt;
    // 몸털기: 머리에서 시작해 엉덩이로 늦게 번진다. roll(마디, 늦는 정도) = 좌우로 기우는 각도
    const h = step(0, 1, this.shake), beatOf = late => Math.sin(TAU * (SHAKE.rate * this.shakeT - late)) * h, roll = (part, late) => SHAKE[part] * beatOf(late), swing = this.turn + SHAKE.ears * beatOf(0);
    const w = step(0, 1, this.walk), l = this.low = step(0, 1, this.lick), t = this.time;   // low = 핥으려고 숙인 정도(0~1)
    for (const n of this.names) B[n].quaternion.identity();
    const rot = (n, x, y = 0, z = 0) => { B[n].quaternion.setFromEuler(new THREE.Euler(x * D2R, y * D2R, z * D2R, 'YXZ')); };

    // 숨쉬기: 들이쉴 때는 빠르게, 내쉴 때는 천천히
    this.breathPhase = (this.breathPhase + dt * mix(0.40, 0.85, w)) % 1; const bp = this.breathPhase;
    const br = this.breath = bp < 0.42 ? step(0, 0.42, bp) : 1 - step(0.42, 0.95, bp);

    // 꼬리: 모양을 바꿔 가며 계속
    this.wagT += dt; if (this.wagT > this.wagNow[5]) { this.wagT = 0; this.wagI = (this.wagI + 1) % WAGS.length; }
    for (let i = 0; i < 6; i++) this.wagNow[i] += (WAGS[this.wagI][i] - this.wagNow[i]) * (i === 5 ? 1 : 1 - Math.exp(-dt * 3.2));
    const [wa, wb, wo, wl, wf] = this.wagNow; this.wag += dt * wf * mix(1, 0.85, w); const calm = mix(1, 0.72, Math.max(w, l * 0.5)) * this.wagScale;
    const pull = spring(this.tailSide, held(swing, SWAY.tailSide.perTurn, SWAY.tailSide.max), SWAY.tailSpring, dt), lift = spring(this.tailLift, held(this.grow, SWAY.tailLift.perZoom, SWAY.tailLift.max), SWAY.tailSpring, dt);
    for (let i = 0; i < 4; i++) {
      const ph = TAU * this.wag - i * 0.62, k = [0.60, 0.44, 0.30, 0.22][i] * calm, side = wa * k * Math.sin(ph) - pull * SWAY.tailShare[i], up = lift * SWAY.tailShare[i] + wb * k * Math.sin(ph + TAU * wo) - wl * [0.6, 0.3, 0.1, 0][i];
      const d = _a.copy(R['tail' + Math.min(3, i + 1)]).sub(R['tail' + Math.min(2, i)]).normalize();          // 이 마디가 뻗은 방향
      _q.setFromAxisAngle(_b.crossVectors(X, d).normalize(), side * D2R); _p.setFromAxisAngle(X, up * D2R); B['tail' + i].quaternion.copy(_q).multiply(_p);
    }
    const hip = Math.sin(TAU * this.wag - 0.5) * wa / 42 * 1.8 * calm;                                        // 엉덩이도 따라 씰룩

    // 걷기: 네 발이 차례로 (왼뒤 → 왼앞 → 오른뒤 → 오른앞)
    const T = 0.64, duty = 0.62, reach = 0.047 * m * this.legs; if (w > 0) this.stride = (this.stride + dt / T) % 1; else this.stride = 0.12;
    this.travel += dt * w * 2 * reach / (duty * T); const s = this.stride, S1 = Math.sin(TAU * s), S2 = Math.sin(2 * TAU * s + 0.6);
    // 핥기: 혀가 나왔다 들어가는 박자. 다섯 번 핥고 잠깐 쉰다
    if (l > 0.75) this.lickT += dt; const beat = this.lickT * 2.15, inSet = beat % 6.2, lc = inSet < 5 ? inSet % 1 : 0;
    const out = l > 0.75 && inSet < 5 ? (lc < 0.38 ? step(0, 0.38, lc) : 1 - step(0.46, 0.92, lc)) : 0; this.tongue = out * step(0.75, 0.95, l); this.curl = lc;
    const look = Math.sin(t * 0.55) * 3.2 * (1 - w) * (1 - l) + Math.sin(this.lickT * 0.9) * 7 * l, idle = Math.sin(t * 0.37 + 1) * 1.6 * (1 - l);

    B.pelvis.position.set((Math.sin(TAU * s + 0.4) * 0.004 * w + hip * 0.0006) * m, R.pelvis.y + (-0.0065 * w + S2 * 0.0025 * w - (0.006 + this.dip * 0.4) * l + br * 0.0006) * m, R.pelvis.z - 0.008 * l * m);
    rot('pelvis', this.tilt(0) * l, 2.6 * S1 * w + hip, 2.4 * Math.sin(TAU * s + 1.2) * w + hip * 0.5 + roll('pelvis', 0.3));
    rot('spine', this.tilt(1) * l - 0.3 * br, -1.6 * S1 * w - hip * 0.6, -1.4 * Math.sin(TAU * s + 1.2) * w - hip * 0.3 + roll('spine', 0.22));
    rot('chest', this.tilt(2) * l - 0.4 * br, -1.8 * S1 * w - hip * 0.4, -2.2 * Math.sin(TAU * s + 1.2) * w + roll('chest', 0.14));
    const lap = out * l;
    rot('neck1', this.tilt(3) * l + 5 * w + S2 * 1.2 * w - 0.7 * br + idle * 0.4, look * 0.3, roll('neck', 0.08));
    rot('neck2', this.tilt(4) * l + 3 * w - 0.5 * br + idle * 0.3 + 3 * lap, look * 0.35, roll('neck', 0.04));
    rot('head', this.tilt(5) * l + this.nod * (1 - l) - 6 * w - S2 * 1.6 * w + 1.1 * br + idle * 0.3 - 5 * lap, look * 0.35 + 0.8 * S1 * w, look * 0.25 + roll('head', 0));
    rot('jaw', this.jawShut + (13 * (0.25 + 0.75 * step(0.0, 0.5, out)) * (inSet < 5 && l > 0.7 ? 1 : 0)) * step(0.7, 0.9, l));

    this.root.updateMatrixWorld(true);
    // 귀: 고개를 숙이면 중력 쪽으로 늘어지고, 움직임보다 조금 늦게 따라온다
    B.head.getWorldQuaternion(_q); const fwd = _a.set(0, 0, 1).applyQuaternion(_q), pitch = -Math.asin(clamp(fwd.y, -1, 1)) / D2R, vp = clamp((pitch - this.lastPitch) / Math.max(dt, 1e-3), -300, 300); this.lastPitch = pitch;
    const loose = Math.max(this.earSwing, SWAY.earLeast), push = held(swing, SWAY.earSide.perTurn, SWAY.earSide.max), flap = held(Math.abs(this.grow), SWAY.earLift.perZoom, SWAY.earLift.max), front = spring(this.earFront, held(this.turn, SWAY.earFront.perTurn, SWAY.earFront.max), SWAY.earSpring, dt);
    ['earL', 'earR'].forEach((n, i) => {
      const g = -0.80 * Math.max(0, pitch) + S2 * 4 * w, sub = 4, h = dt / sub; for (let k = 0; k < sub; k++) { this.earVel[i] += ((g - this.earLag[i]) * 190 - this.earVel[i] * 13 - vp * 2.2) * h; this.earLag[i] += this.earVel[i] * h; }
      const e = clamp(this.earLag[i], -75, 25) * this.earSwing;   // 선 귀는 고개를 숙여도 거의 처지지 않는다
       const out = i ? -1 : 1;
      const lean = Math.max(out * spring(this.earSide[i], out * flap - push, SWAY.earSpring, dt) * loose, -SWAY.earInward);   // 바깥쪽이 +
      const most = this.earGather[i], tuck = most * step(0, DROOP, -e);   // 고개를 숙인 만큼 얼굴 쪽으로 모은다(ears.js)
      rot(n, e - out * front * loose, 0, out * (1.5 * S2 * w + (most ? 0 : Math.abs(e) * 0.08) - tuck + lean)); B[n].updateMatrixWorld(true);
    });

    const phase = { hL: 0, fL: 0.75, hR: 0.5, fR: 0.25 };
    ['L', 'R'].forEach((k, i) => { this.leg(k, true, (s + phase['f' + k]) % 1, duty, reach, w, l, this.paws[i]); this.leg(k, false, (s + phase['h' + k]) % 1, duty, reach, w, l, this.paws[2 + i]); });

    // 뼈마다 "처음 자세 → 지금 자세" 행렬. late는 조금 늦게 따라와서 긴 털이 출렁이게 한다
    const f = this.first ? 1 : 1 - Math.exp(-dt / 0.07); this.first = false;
    this.names.forEach((n, i) => {
      const e = B[n].matrixWorld.elements, r = R[n], o = i * 12;
      for (let j = 0; j < 3; j++) { this.now[o + j * 4] = e[j]; this.now[o + j * 4 + 1] = e[4 + j]; this.now[o + j * 4 + 2] = e[8 + j]; this.now[o + j * 4 + 3] = e[12 + j] - e[j] * r.x - e[4 + j] * r.y - e[8 + j] * r.z; }
      for (let j = 0; j < 12; j++) this.late[o + j] += (this.now[o + j] - this.late[o + j]) * f;
    });
  }

  // 발 자리를 먼저 정하고, 그 자리에 닿게 관절을 굽힌다(역운동학)
  leg(k, front, u, duty, reach, w, l, paw) {
    const B = this.b, R = this.rest, [n1, n2, n3, n4] = front ? ['upper', 'fore', 'fmeta', 'fpaw'] : ['thigh', 'shin', 'hmeta', 'hpaw'];
    let z, y = 0, tilt, toe;                                    // tilt: 발등이 기우는 각도, toe: 발가락 각도
    if (u < duty) { const a = u / duty, h = step(0.62, 1, a); z = mix(reach, -reach, a); tilt = h * (front ? 26 : 24) - (1 - step(0, 0.25, a)) * 6; toe = h * 16; y = h * 0.004; }
    else {
      const a = (u - duty) / (1 - duty); z = mix(-reach, reach, a * a * (3 - 2 * a));
      y = mix(0.004, 0, a) + (front ? 0.027 : 0.022) * Math.pow(Math.sin(Math.PI * Math.min(1, a * 1.04)), 1.3);
      tilt = front ? mix(26, -6, step(0.35, 0.95, a)) + 48 * Math.sin(Math.PI * clamp(a * 1.25)) : mix(24, -6, step(0.3, 0.95, a)) + 20 * Math.sin(Math.PI * clamp(a * 1.3)); toe = mix(16, -8, step(0.1, 0.8, a)) + 34 * Math.sin(Math.PI * clamp(a * 1.3)) * (front ? 1 : 0.7);
    }
    z *= w; y *= w * this.scale; tilt *= w; toe *= w;
    if (front) { B['scap' + k].quaternion.setFromAxisAngle(X, (-z / reach * 7 - 6 * l) * D2R); B['scap' + k].updateMatrixWorld(true); }
    const F = _c.copy(R[n4 + k]); F.z += z; F.y += y; paw.copy(F);
    const qt = new THREE.Quaternion().setFromAxisAngle(X, tilt * D2R), mid = V().copy(R[n3 + k]).sub(R[n4 + k]).applyQuaternion(qt).add(F);
    const S = B[n1 + k].getWorldPosition(V()), l1 = R[n1 + k].distanceTo(R[n2 + k]), l2 = R[n2 + k].distanceTo(R[n3 + k]), d = V().copy(mid).sub(S), len = Math.min(d.length(), (l1 + l2) * 0.9995); d.normalize();
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), pole = V(0, 0, front ? -1 : 1); pole.addScaledVector(d, -pole.dot(d)).normalize();
    const knee = V().copy(S).addScaledVector(d, a).addScaledVector(pole, h), end = V().copy(S).addScaledVector(d, len);
    const aim = (n, child, from, to) => {
      const q = new THREE.Quaternion().setFromUnitVectors(V().copy(R[child + k]).sub(R[n + k]).normalize(), V().copy(to).sub(from).normalize());
      B[n + k].quaternion.copy(B[n + k].parent.getWorldQuaternion(_q).invert()).multiply(q); B[n + k].updateMatrixWorld(true);
    };
    aim(n1, n2, S, knee); aim(n2, n3, knee, end);
    B[n3 + k].quaternion.copy(B[n2 + k].getWorldQuaternion(_q).invert()).multiply(qt); B[n3 + k].updateMatrixWorld(true);
    _p.setFromAxisAngle(X, toe * D2R); B[n4 + k].quaternion.copy(B[n3 + k].getWorldQuaternion(_q).invert()).multiply(_p); B[n4 + k].updateMatrixWorld(true);
  }
}
