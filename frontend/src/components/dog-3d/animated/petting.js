// 쓰다듬을 때의 강아지. 만지는 곳마다 좋아하는 몸짓이 다르다. 고개는 마우스를 따라가지 않고, 기분에 따라 스스로 움직인다.
import * as THREE from 'three';
import { clamp, step } from './acts.js';

const TAU = Math.PI * 2, PLACES = ['head', 'chin', 'side', 'back', 'rump', 'belly', 'paw'];
const SWING = 1.3; // 손길에 몸이 흔들리는 빠르기(초당 번). 손을 아무리 빨리 움직여도 이보다 빠르면 떠는 것처럼 보인다
const KICK = 3.6; // 옆구리를 긁어 줄 때 뒷발이 허공을 차는 빠르기(초당 번)
const JOLLY = 0.05; // 이만큼(강아지 크기에 곱하는 m/s)은 문질러야 좋아한다

/** 만진 살이 어느 곳인지. 뼈 이름과, 처음 모형에서 그 살이 보는 쪽으로 정한다 */
export function placeOf({ bone, rest }) {
  if (/^(head|jaw|ear)/.test(bone)) return bone === 'jaw' || (rest.y < 0.283 && Math.abs(rest.x) < 0.045) ? 'chin' : 'head';
  if (/^(fore|fmeta|fpaw|shin|hmeta|hpaw)/.test(bone)) return 'paw';
  if (/^(pelvis|tail|thigh)/.test(bone)) return 'rump'; if (/^neck/.test(bone)) return rest.z > 0.165 || rest.y < 0.27 ? 'chin' : 'back';
  return rest.y > 0.262 ? 'back' : rest.y < 0.185 && Math.abs(rest.x) < 0.045 ? 'belly' : 'side';
}

export function createPetting() {
  const much = Object.fromEntries(PLACES.map(p => [p, 0])), last = new THREE.Vector3(), rub = new THREE.Vector3(); let on = false, glad = 0, fast = 0, phase = 0, lean = 0, side = 1, place = 'head', kick = 0, foot = 'hL', held = 0, first = true;
  return {
    get glad() { return glad; }, /** 손이 1초에 움직인 거리(강아지 크기로 나눈 값) */ get fast() { return fast; }, rub,
    /** hit = 손이 닿은 살(feel.js의 touch) 또는 null. hand = 화면과 나란한 면에서 손이 있는 자리(m). 살의 자리로 재면 강아지가 흔들리는 것까지 손이 움직인 것으로 세어 계속 떤다. u = 강아지 크기 */
    feel(hit, hand, dt, u) {
      on = Boolean(hit); if (!hit) { fast *= Math.exp(-dt * 6); first = true; rub.multiplyScalar(Math.exp(-dt * 8)); return; }
      if (first) last.copy(hand); const way = hand.clone().sub(last), far = way.length() / u; last.copy(hand); first = false; const v = Math.min(far / dt, 0.9);
      fast += (v - fast) * (1 - Math.exp(-dt * 7)); if (far > 1e-5) rub.lerp(way.divideScalar(far * u).multiplyScalar(clamp(v / 0.18)), 1 - Math.exp(-dt * 16)); else rub.multiplyScalar(Math.exp(-dt * 8));
      phase += dt * SWING * clamp(fast / 0.25); place = placeOf(hit); if (Math.abs(hit.rest.x) > 0.02) side = Math.sign(hit.rest.x);
    },
    /** 만지는 동안의 자세를 더한다 */
    pose(P, dt, t) {
      const rubbing = on && fast > JOLLY; glad = clamp(glad + (rubbing ? dt / 0.35 : on ? -dt / 2.5 : -dt / 0.7)); for (const p of PLACES) much[p] += ((on && p === place ? 1 : 0) - much[p]) * (1 - Math.exp(-dt * (on ? 4.5 : 2.5)));
      if (glad <= 0) { held = 0; lean = 0; return; } held += rubbing ? dt : 0; lean += (side - lean) * (1 - Math.exp(-dt * 1.6));
      const k = step(0, 1, glad), quick = clamp(fast / 0.35), beat = Math.sin(TAU * phase), slow = Math.sin(TAU * 0.32 * t), m = much, s = lean;
      // 어디를 만져도: 눈은 뜬 채로 웃고, 귀를 뒤로 눕히고, 꼬리를 빠르게 흔들고, 몸이 손길에 따라 조금씩 흔들린다
      P.smile = k; P.flap[0] -= 9 * k; P.flap[1] -= 9 * k; P.excited = Math.max(P.excited, k); P.jaw += 3 * k; P.turn('head', (-5 + 1.4 * slow) * k, 0, 2.0 * beat * quick * k); P.x += 0.0022 * beat * quick * k;
      // 머리: 정수리를 손에 밀어 올린다
      const h = m.head * k; P.turn('neck1', -4 * h); P.turn('neck2', -5 * h, 0, (-5 * s + 2 * slow) * h); P.turn('head', (4 + 2.2 * beat * quick) * h, 0, (-9 * s + 3 * slow) * h); P.y += 0.003 * h;
      // 턱과 목: 턱을 들고 목을 길게 뺀다
      const c = m.chin * k; P.turn('neck1', -9 * c); P.turn('neck2', -10 * c, 0, 3 * slow * c); P.turn('head', (-17 + 1.8 * beat * quick) * c, 0, 5 * slow * c); P.jaw -= 5 * c;
      // 옆구리와 배: 손 쪽으로 기대고, 그쪽 뒷발이 저절로 허공을 긁는다
      const r = Math.max(m.side, m.belly) * k; P.x += 0.010 * s * r; P.turn('pelvis', 0, 3 * s * r, 5 * s * r); P.turn('spine', 0, -4 * s * r, 3 * s * r); P.turn('chest', 0, 2 * s * r, 2 * s * r); P.turn('neck1', -5 * r, 7 * s * r); P.turn('neck2', -5 * r, 8 * s * r, -6 * s * r); P.turn('head', -6 * r, 5 * s * r, -9 * s * r);
      const want = Math.max(m.side, m.belly) > 0.5 && held > 0.5 && rubbing; if (kick < 0.05) foot = s > 0 ? 'hL' : 'hR'; kick = clamp(kick + (want ? dt / 0.25 : -dt / 0.35)); const j = step(0, 1, kick) * k;
      if (j > 0) { const f = P.feet[foot], a = TAU * KICK * t, o = foot === 'hL' ? 1 : -1; f.y += (0.048 + 0.018 * Math.sin(a)) * j; f.z += (0.030 + 0.026 * Math.cos(a)) * j; f.x += 0.012 * o * j; f.tilt += (14 + 22 * Math.sin(a)) * j; f.toe += (26 + 26 * Math.sin(a - 0.8)) * j; P.x -= 0.008 * o * j; P.turn('pelvis', 0, 0, 5 * o * j); }
      // 등: 등을 손에 밀어 올리며 기지개 켜듯 고개를 든다
      const b = m.back * k; P.y += (0.004 + 0.003 * beat * quick) * b; P.turn('neck1', -7 * b); P.turn('neck2', -7 * b, 0, 4 * slow * b); P.turn('head', -9 * b, 0, 6 * slow * b);
      // 엉덩이: 엉덩이를 치켜들고 씰룩거리며 앞은 낮춘다
      const e = m.rump * k, wig = Math.sin(TAU * 1.8 * t); P.turn('pelvis', 7 * e, 6 * wig * e, 5 * wig * e); P.turn('spine', 0, -5 * wig * e, -3 * wig * e); P.turn('neck1', -9 * e, -3 * wig * e); P.turn('neck2', -5 * e); P.turn('head', -8 * e, 0, 4 * slow * e); P.y -= 0.006 * e; P.x += 0.004 * wig * e;
      P.feet.fL.z += 0.014 * e; P.feet.fR.z += 0.014 * e; P.calm *= 1 + 0.25 * e;
    },
  };
}
