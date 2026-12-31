// 달리는 자세. 뒷발 둘이 밀고(0~0.4) 앞발 둘이 받는(0.46~0.9) 네 박자 달리기를 한 걸음(s = 0~1)의 어디쯤인지로 만든다.
// 다리의 자리는 motion.js의 leg가 정하고, 여기서는 몸통이 휘고 기울고 떠오르는 만큼을 Pose에 더한다.
import { mix } from "./acts.js";

const TAU = Math.PI * 2;
/** 발이 땅에 닿는 차례. 왼뒤 → 오른뒤 → 왼앞 → 오른앞 */
export const RUN_PHASE = { hL: 0, hR: 0.12, fL: 0.46, fR: 0.58 };
/** 한 걸음 가운데 발이 땅에 닿아 있는 동안 */
export const RUN_DUTY = 0.31;
/** 달리기로 넘어가고 멈추는 시간, 들판에서 걷기 시작하고 멈추는 시간(초) */
export const RUN_EASE = 0.35;
export const STEP_EASE = 0.4;
const CURL = 13; // 네 발을 모을 때 허리가 둥글게 말리는 각도
const PITCH = 7; // 뒷발로 밀 때 앞이 들리고, 앞발로 받을 때 엉덩이가 들리는 각도
const HOP = 0.009; // 몸이 떠오르고 내려앉는 높이

/** 한 걸음의 시간(초). 다리가 짧으면 발을 더 자주 놀린다. dash = 힘껏 달리는 정도 */
export const runTime = (legs, dash) => mix(0.43, 0.39, dash) * Math.pow(legs, 0.4);
/** 디딘 발이 앞뒤로 움직이는 거리의 절반 */
export const runReach = (dash) => mix(0.1, 0.122, dash);

/**
 * @param {import("./acts.js").Pose} P
 * @param run 달리는 정도(0~1)
 * @param s 한 걸음의 어디쯤인지
 * @param trunk 엉덩관절에서 어깨까지의 길이(보통 강아지 기준)
 * @param steer 도는 빠르기(라디안/초, 왼쪽이 +)
 * @param push 빨라지거나(+1) 느려지는(-1) 정도
 */
export function runPose(P, run, s, trunk, steer, push) {
  const g = run * Math.min(1, Math.pow(P.legs, 0.7)); // 다리가 짧으면 몸도 덜 출렁인다
  const curl = Math.cos(TAU * (s - 0.97)) * g; // 네 발이 배 밑에 모이면 1, 앞뒤로 쭉 뻗으면 -1
  const up = Math.cos(TAU * (s - 0.21)) * g; // 앞이 들리면 1, 엉덩이가 들리면 -1
  const hop = -Math.cos(2 * TAU * (s - 0.18)) * g;
  P.turn("pelvis", -CURL * curl - PITCH * up);
  P.turn("spine", CURL * 0.66 * curl);
  P.turn("chest", CURL * 0.34 * curl);
  // 목은 앞으로 뻗고, 몸이 흔들려도 머리는 앞을 본다
  P.turn("neck1", 13 * g + 0.45 * PITCH * up);
  P.turn("neck2", 3 * g + 0.2 * PITCH * up);
  P.turn("head", -13 * g + 0.2 * PITCH * up + 2.5 * Math.sin(TAU * (s - 0.5)) * g);
  // 골반이 뼈대의 뿌리라, 몸 가운데를 축으로 기울고 휘게 하려면 골반을 반대로 옮긴다
  P.y += HOP * hop - 0.023 * g - trunk * (0.46 * Math.sin((PITCH * Math.PI) / 180) * up + 0.06 * curl);
  P.z += 0.012 * curl;
  P.calm *= 1 - 0.55 * run;
  P.stream += 9 * Math.sin(TAU * (s - 0.35)) * g;
  // 박차고 나갈 때는 몸을 앞으로 낮추고, 멈출 때는 앞발로 버티며 엉덩이를 뒤로 뺀다
  const stop = Math.max(0, -push);
  P.z += 0.02 * push;
  P.y -= 0.014 * Math.abs(push);
  P.turn("pelvis", -5 * stop);
  P.turn("neck1", 4 * push);
  P.feet.fL.z += 0.03 * stop;
  P.feet.fR.z += 0.02 * stop;
  // 도는 쪽으로 몸을 기울이고 고개부터 돌린다
  const bend = Math.max(-1, Math.min(1, steer / 4.5));
  P.turn("pelvis", 0, 0, -9 * bend * g);
  P.x += 0.03 * bend * g;
  P.turn("spine", 0, 5 * bend);
  P.turn("chest", 0, 6 * bend);
  P.turn("neck1", 0, 7 * bend);
  P.turn("neck2", 0, 6 * bend);
  P.turn("head", 0, 5 * bend, 5 * bend * g);
}
/** 디디는 자리를 앞뒤로 옮기는 거리(디디는 거리의 몇 배). 앞발은 어깨 밑에 가깝게, 뒷발은 배 밑으로 깊숙이 디딘다 */
export const RUN_SHIFT = { front: -0.26, hind: 0.12 };

const WALK_PACE = 0.28; // 걸을 때 나아가는 빠르기(m/s, 보통 강아지)
const TURN = [3.6, 5.2]; // 걸으면서, 달리면서 도는 가장 빠른 빠르기(라디안/초)
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** 지금 멈추기 시작하면 다 멈출 때까지 가는 정도. k = 지금의 정도(0~1), 부드럽게(step) 줄어드는 빠르기를 더한 값 */
const coast = (k) => k ** 3 - k ** 4 / 2;

/**
 * 강아지를 바닥 위의 한 점으로 데려간다. 몸이 나아가는 만큼만 발을 내딛고, 서야 할 자리에서 멈추게 미리 속도를 줄인다.
 * @param motion 지금 강아지의 Motion을 돌려주는 함수
 */
export function createRunner(motion) {
  let speed = 0, turning = 0, push = 0, moved = false;
  return {
    /** 한 장면만큼 간다. 다 왔으면 true. yaw를 주면 도착해서 그쪽을 본다 */
    go(x, z, dt, { fast = false, stop = 0.012, yaw = null } = {}) {
      const m = motion(), a = m.at, u = m.scale, dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz), isClose = d < stop * u;
      const off = isClose ? (yaw === null ? 0 : turnTo(a.yaw, yaw)) : turnTo(a.yaw, Math.atan2(dx, dz));
      if (isClose && Math.abs(off) < 0.05) {
        if (m.action === "walk") m.action = null;
        m.wantRun = false;
        return true;
      }
      moved = true;
      const most = TURN[fast ? 1 : 0], legs = m.pose.legs;
      turning += (Math.max(-most, Math.min(most, off * 7)) - turning) * (1 - Math.exp(-dt / 0.07));
      a.yaw = turnTo(0, a.yaw + turning * dt);
      const slow = WALK_PACE * legs * u, quick = ((2 * runReach(m.dash)) / (RUN_DUTY * runTime(legs, m.dash))) * legs * u;
      const toWalk = 1.5 * quick * RUN_EASE * coast(m.run) + 0.1 * u, toStand = slow * STEP_EASE * coast(m.walk);
      m.action = isClose || d > toStand ? "walk" : null;
      m.left = 9;
      m.wantRun = fast && d > toWalk + (m.wantRun ? 0 : 0.15 * u) && Math.abs(off) < 1.1;
      const ahead = Math.max(0, Math.cos(off)); // 뒤를 돌 때는 거의 제자리에서 돈다
      const before = speed;
      speed += (isClose ? -speed : m.pace * Math.max(ahead ** 2, 0.35 * m.run) - speed) * (1 - Math.exp(-dt / 0.08));
      const gain = (speed - before) / Math.max(dt, 1e-3) / (8 * u); // 빨라지면 +, 느려지면 -
      push += (Math.max(-1, Math.min(1, gain)) - push) * (1 - Math.exp(-dt / 0.07));
      const s = Math.min(d, speed * dt), k = Math.min(1, d / (0.15 * u)); // 다 왔을 때는 목표 쪽으로 바로 다가간다
      if (d > 0) {
        a.x += (Math.sin(a.yaw) * k + (dx / d) * (1 - k)) * s;
        a.z += (Math.cos(a.yaw) * k + (dz / d) * (1 - k)) * s;
      }
      m.glide = Math.max(0.3, Math.min(1, speed / Math.max(m.pace, 1e-4)));
      m.steer = turning;
      m.push = push;
      return false;
    },
    /** 장면마다 마지막에. 가지 않은 장면에서는 발을 제자리에 모은다 */
    settle() {
      if (!moved) {
        speed = turning = push = 0;
        motion().glide = motion().steer = motion().push = 0;
      }
      moved = false;
    },
  };
}
