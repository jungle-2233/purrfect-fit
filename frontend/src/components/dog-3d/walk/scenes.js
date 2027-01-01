// 강아지끼리 노는 놀이의 차례. 놀이가 시작된 뒤의 시간만 알면 누가 어디서 무엇을 하는지가 정해져서, 보는 사람마다 같은 모습이 된다.
// 길이는 모두 보통 강아지 기준(m)이고, 노는 강아지들의 평균 크기(unit)를 곱한다. 화면 없이도 시험할 수 있다.
import { during, mix, step } from "../animated/acts.js";

const TAU = Math.PI * 2;
/** 놀이마다 걸리는 시간(초)과 함께할 수 있는 강아지 수. 서버(backend/app/walks/play.py)와 같아야 한다 */
export const KINDS = {
  sniff: { seconds: 11.5, dogs: [2, 2] },
  roll: { seconds: 13.6, dogs: [1, 2] },
  chase: { seconds: 11, dogs: [2, 5] },
  tug: { seconds: 11, dogs: [2, 2] },
  ball: { seconds: 11, dogs: [1, 5] },
};
const GATHER = 1.8; // 처음 모이는 시간
const REARED = 0.15; // 일어서서 앞발로 칠 때 둘의 가운데에서 떨어지는 거리(m)
const CLOSE = 0.24; // 뒤쫓는 강아지의 코에서 앞선 강아지의 꼬리까지(m)
const LATE = 0.3; // 앞선 강아지가 달아난 뒤 이만큼(초) 있다가 뒤쫓는다
const LEAD = 0.45; // 달릴 때 이만큼(초) 앞을 보고 간다

/** 놀이의 가운데와 방향에서 [앞, 왼쪽]으로 떨어진 자리 */
const spotOf = ({ x, z, yaw, unit }) => (ahead, left) => ({
  x: x + (Math.sin(yaw) * ahead + Math.cos(yaw) * left) * unit, z: z + (Math.cos(yaw) * ahead - Math.sin(yaw) * left) * unit,
});
const stand = (at, yaw, want = {}, more = {}) => ({ ...at, yaw, fast: true, want, look: null, act: null, ...more });

/** 코를 맞대고, 뒤로 돌아가 엉덩이 냄새를 맡고, 서로 꼬리를 물고 빙글 돈다 */
function sniff(play, i, t) {
  const at = spotOf(play), [a, b] = play.dogs, { yaw, unit } = play, first = i === 0, mate = 1 - i;
  const front = at(a.front / unit * -1 - 0.015, 0), back = at(b.front / unit + 0.015, 0), glee = { glee: 1 };
  if (t < GATHER + 1.2) return stand(first ? front : back, first ? yaw : yaw + Math.PI, { ...glee, gaze: 0.9, sniff: t > GATHER ? 1 : 0 }, { look: { dog: mate, part: "nose" } });
  const tail = (a.front + a.back + b.front + 0.03 * b.scale) / unit; // 뒤에서 코가 꼬리 밑에 닿는 거리
  if (t < 8) {
    if (first) return stand(front, yaw, { glee: 1, gaze: during(5, 5.5, 7.2, 7.8, t) * 0.8 }, { look: { dog: 1, part: "nose" } });
    if (t < GATHER + 1.95) return stand(at(-0.05, 0.5), null, { gaze: 0.4 }, { look: { dog: 0, part: "tail" }, isPassing: true });
    if (t < GATHER + 2.5) return stand(at(-tail * 0.8, 0.42), null, { gaze: 0.4 }, { look: { dog: 0, part: "tail" }, isPassing: true });
    return stand(at(-tail, 0), yaw, { glee: 0.6, gaze: 1, sniff: 1 }, { look: { dog: 0, part: "tail" } });
  }
  if (t < 10.9) {
    // 반대로 나란히 서서 서로의 꼬리 쪽을 보며 돈다
    const far = (0.22 * (a.scale + b.scale)) / 2 / unit, turn = (s) => ((s - 8) * 0.26) / far + 0.4, s = turn(t + 0.5), angle = s + (first ? 0 : Math.PI);
    const mid = -(a.front + a.back / 2) / unit, on = at(mid + Math.cos(angle) * far, Math.sin(angle) * far);
    return stand(on, yaw + angle + Math.PI / 2, { glee: 0.8, gaze: 1, sniff: 1, curl: 0.8 }, { look: { dog: mate, part: "tail" }, fast: t < 8.5, isMoving: true });
  }
  return stand(null, null, { glee: 1, gaze: 0.8 }, { look: { dog: mate, part: "nose" } });
}

/** 혼자 벌러덩 누워 등을 비비며 뒹굴고 일어나 몸을 턴다 */
function rollAlone(play, t) {
  const k = t - GATHER, end = 3.9; // 등을 비비는 시간
  if (k < 0) return stand(spotOf(play)(0, 0), play.yaw, { glee: 1 });
  const turned = mix(0, 0.5, step(0.35, 1.15, k)) + mix(0, 0.5, step(end, end + 0.75, k)) + 0.05 * Math.sin(TAU * 0.55 * k) * during(1.2, 1.7, end - 0.5, end, k);
  return stand(null, null, { lie: during(0, 0.4, end + 0.7, end + 1.1, k), roll: turned, side: play.hand, wiggle: during(0.9, 1.3, end - 0.2, end + 0.2, k), glee: 1 }, { act: k > end + 1.35 ? "shake" : null });
}

const FALLS = [[5.3, 7.7], [8.4, 10.9]]; // 먼저 넘어지는 강아지와 나중에 넘어지는 강아지가 [넘어지는 때, 일어나려고 도는 때]

/** 둘이 부대끼며 논다: 일어서서 앞발로 투닥거리다가, 하나가 넘어지면 다른 하나가 덮쳐서 살살 물고, 뒤집어서 되갚는다 */
function roll(play, i, t) {
  if (play.dogs.length === 1) return rollAlone(play, t);
  const at = spotOf(play), mate = 1 - i, me = play.dogs[i], way = i ? 1 : -1, yaw = play.yaw + (i ? Math.PI : 0), nose = { look: { dog: mate, part: "nose" } };
  const [down, up] = FALLS[mate], [mateDown, mateUp] = FALLS[i]; // 둘째(i = 1)가 먼저 넘어진다
  if (t < 5.3) {
    const far = mix(me.front / play.unit + 0.05, (REARED * me.scale) / play.unit, step(2.5, 2.9, t));
    return stand(at(way * far, 0), yaw, { bow: during(GATHER - 0.2, GATHER + 0.15, 2.5, 2.8, t), rear: during(2.95, 3.3, 4.9, 5.25, t) * 0.82, nip: during(3, 3.4, 4.9, 5.2, t) * 0.8, glee: 1, gaze: 0.8 }, nose);
  }
  if (t >= down && t < up + 1.2) {
    const turned = mix(0, 0.5, step(down + 0.05, down + 0.6, t)) + mix(0, 0.5, step(up, up + 0.7, t)) + 0.06 * Math.sin(TAU * 0.6 * t) * during(down + 0.8, down + 1.2, up - 0.4, up, t);
    return stand(null, null, { lie: during(down - 0.2, down + 0.1, up + 0.6, up + 0.9, t), roll: turned, side: play.hand, wiggle: during(down + 0.4, down + 0.8, up - 0.2, up + 0.2, t), nip: during(down + 0.5, down + 0.8, up - 0.2, up + 0.1, t), glee: 1 });
  }
  const roll = t < down ? 0 : 1; // 이미 구른 바퀴. 안 적으면 거꾸로 되돌아 구른다
  if (t >= mateDown + 0.1 && t < mateUp + 0.3) {
    // 넘어진 상대에게 덮쳐서 배와 목을 문다
    const k = during(mateDown + 0.7, mateDown + 1, mateUp - 0.1, mateUp + 0.2, t);
    return stand(null, null, { roll, nip: k, paw: k, glee: 1, gaze: 1 }, { look: { dog: mate, part: "belly" }, beside: { dog: mate, side: play.hand, ahead: 0.06 + 0.05 * Math.sin(TAU * 0.35 * t) } });
  }
  return stand(null, null, { roll, glee: 1, gaze: t < 12.2 ? 0.8 : 0 }, { ...nose, act: t > 12.3 ? "shake" : null });
}

/** 놀자고 앞을 낮췄다가 달아나고 뒤쫓는다. 중간에 멈춰 마주 보고, 이번에는 반대로 쫓는다 */
function chase(play, i, t) {
  const { dogs, hand } = play, at = spotOf(play), n = dogs.length, wide = 1.02 + 0.08 * Math.max(0, n - 2), deep = 0.74 + 0.06 * Math.max(0, n - 2);
  const pace = Math.min(...dogs.map(({ quick }) => quick)) / play.unit * 0.92, round = pace / ((wide + deep) / 2); // 가장 느린 강아지도 따라올 빠르기
  const ring = (s) => at(Math.cos(s) * deep, Math.sin(s) * wide * hand), HALF = 4.1, first = GATHER + 1.1, rest = first + HALF, second = rest + 1.5;
  // 앞에 선 강아지들의 몸길이만큼 뒤에서 달린다
  const behind = (order) => dogs.slice(0, order).reduce((sum, { back }, k) => sum + back + dogs[k + 1].front + CLOSE * play.unit, 0) / play.unit / ((wide + deep) / 2);
  /** 한 바퀴의 각도 s에서 way 쪽으로 달린다 */
  const run = (s, way) => ({ ...stand(ring(s), null, { glee: 1 }), next: ring(s + way * round * LEAD), isMoving: true });
  if (t < first) return stand(ring(-behind(i)), null, { bow: i % 2 ? during(GATHER, GATHER + 0.3, first - 0.1, first + 0.2, t) : 0, glee: 1, gaze: 0.8 }, { look: { dog: i ? 0 : 1, part: "nose" }, facing: i ? 0 : 1, isLoose: true });
  const speed = (s) => { const k = Math.max(0, s); return k - 0.3 * (1 - Math.exp(-k / 0.3)); }; // 서서히 빨라진다
  const stop = speed(HALF) * round;
  if (t < rest) return run(speed(t - first - (i ? LATE : 0)) * round - behind(i), 1);
  if (t < second) return stand(ring(stop - behind(i)), null, { bow: i % 2 ? 0 : during(rest + 0.45, rest + 0.8, second - 0.1, second + 0.2, t), glee: 1, gaze: 0.8 }, { look: { dog: i === n - 1 ? i - 1 : n - 1, part: "nose" }, facing: i === n - 1 ? i - 1 : n - 1, isLoose: true });
  // 맨 뒤에 있던 강아지가 이번에는 앞에서 달아난다
  if (t < second + HALF - 1.2) return run(stop - behind(i) - speed(t - second - (i < n - 1 ? LATE : 0)) * round, -1);
  return stand(null, null, { glee: 1, gaze: 0.7 }, { look: { dog: (i + 1) % n, part: "nose" } });
}

const HELD = 0.2375 * (14 / 18) / 2; // 터그 줄에서 두 강아지가 무는 곳 사이의 절반(m). 줄의 길이는 toys.js와 같다
export const TUG = { bite: GATHER + 0.8, pull: GATHER + 1.6, letGo: 8.2, putDown: 9.5 }; // 줄을 무는 때, 당기기 시작하는 때, 한쪽이 놓는 때, 이긴 쪽이 내려놓는 때

/** 줄을 양쪽에서 물고 밀고 당긴다. 한쪽이 놓치면 이긴 쪽이 줄을 물고 턴다 */
function tug(play, i, t) {
  const at = spotOf(play), me = play.dogs[i], { unit, yaw } = play, way = i ? 1 : -1, face = yaw + (i ? Math.PI : 0), mate = { dog: 1 - i, part: "nose" };
  const isWinner = (play.hand > 0) === (i === 0), low = at(way * (me.reach / unit + HELD), 0);
  const isLate = t < TUG.letGo - 1.5 && !play.bitten?.[i]; // 늦게 왔으면 마저 문 다음 당긴다
  if (t < TUG.pull || isLate) return stand(low, face, { glee: 1, gaze: 0.7, bow: during(0.6, 0.9, TUG.bite - 0.4, TUG.bite - 0.1, t) * 0.8, jaw: t > TUG.bite ? 16 : 0 }, { look: mate, isGrabbing: t > TUG.bite, isHolding: t > TUG.bite });
  if (t < TUG.letGo) {
    const k = step(TUG.pull, TUG.pull + 0.5, t), s = t - TUG.pull, sway = (0.055 * Math.sin(TAU * 0.42 * s) + 0.022 * Math.sin(TAU * 1.05 * s)) * k + (isWinner === (i === 1) ? 1 : -1) * 0.05 * step(TUG.letGo - 1.2, TUG.letGo, t);
    return stand(at(way * (me.front / unit + HELD * 1.02) + sway, 0), face, { glee: 0.9, tug: k, jaw: 5 }, { isBracing: true, isHolding: true });
  }
  if (!isWinner) return stand(null, null, { glee: 1, gaze: 0.9, bow: during(TUG.letGo + 0.3, TUG.letGo + 0.6, 9.6, 10, t) }, { look: mate });
  return stand(null, null, { glee: 1, thrash: during(TUG.letGo + 0.1, TUG.letGo + 0.3, TUG.putDown - 0.35, TUG.putDown - 0.1, t), jaw: t < TUG.putDown + 0.5 ? 5 : 0, gaze: t > 10.2 ? 0.8 : 0 }, { look: mate, isGrabbing: t > TUG.putDown && t < TUG.putDown + 0.65, isHolding: t < TUG.putDown + 0.5 });
}

const THROWN = 0.7; // 공을 던지는 때
const FLY = [0.95, 0.42, 0.75]; // 처음 떨어질 때까지, 한 번 튀어 다시 떨어질 때까지, 굴러서 멈출 때까지 걸리는 시간
const BALL_UP = 0.72; // 공을 던지는 높이. 강아지 위로 날아간다
const DASHING = 1.15; // 공을 쫓을 때는 이만큼 더 빨리 달린다
const farOf = ({ dogs, unit }) => Math.min(4.2, (2.9 * Math.min(...dogs.map(({ quick }) => quick))) / unit); // 가장 느린 강아지도 제때 다녀올 거리

/** 던진 공이 있는 자리 { x, y, z }와 지금까지 땅 위로 나아간 거리(m). r = 공의 반지름(m) */
export function ballAt(play, t, r) {
  const far = farOf(play), at = spotOf(play), k = t - THROWN, [a, b, c] = FLY, start = -0.5;
  let ahead, y;
  if (k < 0) [ahead, y] = [start - 0.12 * step(0.3, 0.6, t), BALL_UP + 0.05 * Math.sin(t * 5)]; // 던지려고 뒤로 젖힌다
  else if (k < a) { const p = k / a; ahead = mix(start - 0.12, far * 0.74, p); y = mix(BALL_UP, 0, p * p) + 2.2 * p * (1 - p) * 0.55; }
  else if (k < a + b) { const p = (k - a) / b; ahead = far * mix(0.74, 0.88, p); y = 0.9 * p * (1 - p); }
  else { const p = Math.min(1, (k - a - b) / c); ahead = far * mix(0.88, 1, 1 - (1 - p) * (1 - p)); y = 0; }
  return { ...at(ahead, 0.3 * (1 - ahead / far)), y: r + y * play.unit, gone: ahead * play.unit };
}

/**
 * 던진 공을 쫓아가 물어 온다. 맨 앞의 강아지가 물고, 나머지는 같이 달린다.
 * play.gone[i] = 그 강아지가 빠졌는지, play.heldAt = 공을 문 때(아직이면 없다). 둘은 games.js와 toybox.js가 적는다
 */
function ball(play, i, t) {
  const { dogs, unit, yaw } = play, at = spotOf(play), far = farOf(play), me = dogs[i], lead = carrierOf(play), order = i < lead ? i + 1 : i, side = order % 2 ? 1 : -1, wide = 0.34 + 0.2 * Math.floor((order - 1) / 2);
  const see = { look: { ball: true } }, glee = { glee: 1, gaze: 0.9 };
  if (t < THROWN + 0.12 + (i === lead ? 0 : 0.18 * order)) return stand(null, yaw, { ...glee, bow: during(0.1, 0.4, THROWN - 0.05, THROWN + 0.25, t) * 0.8 }, see);
  const { heldAt } = play, trip = ((far * unit) / me.quick) / DASHING + 0.6;
  if (heldAt === undefined || t < heldAt + 0.3) {
    if (i !== lead) return stand(at(far - 0.15 * order, side * wide), null, glee, { ...see, isLoose: true });
    const isDown = t > THROWN + FLY[0] + FLY[1] + 0.3;
    return stand(at(far - me.reach / unit, 0), yaw, { ...glee, jaw: isDown ? 18 : 0 }, { ...see, isGrabbing: isDown });
  }
  const home = heldAt + 0.3 + trip;
  if (i !== lead) return stand(at(0.75 + 0.12 * order, side * (wide + 0.12)), null, glee, { look: { dog: lead, part: "nose" }, facing: t > home ? lead : undefined, isLoose: true });
  if (t < home) return stand(at(0.12, 0), yaw + Math.PI, { glee: 1, jaw: 17 }, { isHolding: true });
  return stand(null, yaw + Math.PI, { glee: 1, jaw: t < home + 0.4 ? 17 : 0 }, { isGrabbing: t < home + 0.75, isHolding: t < home + 0.4, isGiving: true, act: t > home + 1.1 ? "joy" : null });
}
/** 공을 물어 올 강아지의 번호. 앞의 강아지가 빠졌으면 다음 강아지 */
export const carrierOf = ({ dogs, gone }) => Math.max(0, dogs.findIndex((_, i) => !gone?.[i]));

const MAKE = { sniff, roll, chase, tug, ball };

/**
 * 지금 그 강아지가 할 일.
 * @param play { kind, x, z, yaw, unit, hand(1이나 -1. 도는 쪽), dogs: [{ front 가운데에서 코까지, back 꼬리까지, reach 고개를 숙여 바닥의 물건을 물 때 입까지, scale, quick 달리는 빠르기(m/s) }] }
 * @param i 놀이에서 몇 번째 강아지인지
 * @param t 놀이가 시작된 뒤의 시간(초)
 * @returns 다 끝났으면 null. { x, z(없으면 그 자리에 있는다), yaw(없으면 가는 쪽), fast, next 달릴 때 앞을 볼 자리, isMoving 움직이는 자리인지, isPassing 지나가는 자리인지, isLoose 대충 그 근처면 되는지, facing 마주 볼 강아지의 번호, beside 옆에 붙을 누운 강아지 { dog, side 왼쪽이면 1, ahead 머리 쪽으로 옮긴 거리 }, isGrabbing 바닥으로 고개를 숙이는지, isHolding 입에 물고 있는지, isBracing 버티며 끌려가는지, want 자세(romp.js), look { dog, part }나 { ball }, act 몸짓(acts.js) }
 */
export function partOf(play, i, t) {
  if (t >= KINDS[play.kind].seconds) return null;
  return MAKE[play.kind](play, i, Math.max(0, t));
}
