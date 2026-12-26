// 몸통 옷의 앞다리 구멍. 처지기 전 옷감 위에 한 번만 그리고, 옷감이 처지거나 접혀도 같은 점을 쓴다.
import { blur, clamp, COLS, mix } from "./grid.js";

const HALF = COLS / 2;
const POWER = 2.4; // 2면 타원, 클수록 네모에 가깝다
const WIDER = 0.3; // 옷이 커진 만큼에서 구멍이 따라 커지는 몫
const WIDEST = 1.15; // 큰 옷도 구멍은 딱 맞는 옷의 이 배까지만 커진다
const ELBOW = 1.3; // 팔꿈치가 걸리지 않게 뒤쪽은 앞쪽보다 이만큼 더 판다
const SHOULDER = 0.02; // 구멍과 목솔기 사이에 남길 어깨 천(m)
const SHOULDER_SHARE = 0.08; // 작은 옷은 등 길이의 이 몫만큼

/**
 * 옷감 위의 자리는 "목솔기에서 내려온 길이(down)"와 "배 가운데에서 옆으로 간 길이(away)"로 잰다.
 * @param rows 옷의 앞뒤 방향 줄 수
 * @param at (줄, 칸, 띄울 거리, 담을 곳) => 처지기 전 옷감이 놓인 자리
 * @param down 점마다 목솔기에서 잰 길이, backLen = 옷의 등 길이
 * @param fitted 딱 맞는 옷이었을 때의 결과. 헐렁한 옷은 구멍이 이것보다 조금만 커진다. grow = 옷이 몸통보다 몇 배 큰지
 * @returns hole: 점마다 구멍 가장자리까지의 거리(음수면 구멍 안), away, along: 점마다 다리 가운데에서 앞쪽(목 쪽)으로 잰 길이,
 *   holes: 구멍 두 개의 크기와 자리, angle: 가까운 쪽 구멍의 가운데에서 본 방향(라디안), widen: 구멍이 커진 배수
 */
export function armholes(body, { rows, at, down, backLen, fitted = null, grow = 1 }) {
  const { scale: S } = body,
    N = rows * COLS,
    hole = new Float32Array(N).fill(9),
    angle = new Float32Array(N),
    along = new Float32Array(N),
    away = measureAway(rows, at),
    widen = Math.min(WIDEST, 1 + (grow - 1) * WIDER),
    shoulder = Math.min(SHOULDER, backLen * SHOULDER_SHARE),
    armTop = body.at([0.05, 0.199, 0.09])[1],
    inner = 0.0145 * S * body.fit.girth; // 배 가운데에서 다리 안쪽까지
  const holes = body.legs.map((leg, n) => {
    const { mids, spots, slant } = legLine(rows, at, down, away, leg),
      first = spots.findIndex(({ x }) => x >= inner),
      last = spots.findIndex(({ y }, k) => k > first && (y > armTop || k === HALF - 5)),
      from = mix(spots[first - 1].wide, spots[first].wide, (inner - spots[first - 1].x) / (spots[first].x - spots[first - 1].x)),
      half = Math.min((spots[last].wide - from) / 2, fitted ? fitted.holes[n].half * widen : 9),
      mid = from + half,
      ra = (leg.half + leg.loft * 0.35 + 0.004 * S) * widen * slant,
      back = ra * ELBOW;
    // 목솔기 쪽은 어깨 천이 남는 데까지만 연다
    let front = ra;
    for (let k = first; k <= last; k++) {
      const v = Math.min(1, Math.abs(spots[k].wide - mid) / half),
        round = (1 - v ** POWER) ** (1 / POWER);
      if (round > 0.3) front = Math.min(front, (mids[k] - shoulder) / round);
    }
    for (let e = 0; e < N; e++) {
      const c = e % COLS,
        k = Math.min(c, COLS - c);
      if (away[e] * leg.side < 0) continue;
      along[e] = mids[k] - down[e];
      const long = along[e] > 0 ? front : back,
        u = along[e] / long,
        v = (away[e] * leg.side - mid) / half,
        far = (Math.abs(u) ** POWER + Math.abs(v) ** POWER) ** (1 / POWER);
      hole[e] = Math.min(hole[e], (far - 1) * long);
      angle[e] = Math.atan2(v * half, along[e]);
    }
    return { leg, front, back, mid, half };
  });
  return { hole, holes, away, along, angle, widen };
}

/** 배 가운데에서 옆으로 잰 길이. 왼쪽은 양수, 오른쪽은 음수 */
function measureAway(rows, at) {
  const away = new Float32Array(rows * COLS),
    p = [0, 0, 0],
    q = [0, 0, 0];
  for (let i = 0; i < rows; i++)
    for (const dir of [1, -1]) {
      let far = 0;
      at(i, 0, 0, p);
      for (let k = 1; k <= HALF; k++) {
        const c = (dir * k + COLS) % COLS;
        at(i, c, 0, q);
        far += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (k < HALF || dir > 0) away[i * COLS + c] = far * dir;
        [p[0], p[1], p[2]] = q;
      }
    }
  return away;
}

/**
 * 다리 가운데를 지나는 선이 옷감의 칸마다 어디를 지나는지.
 * @returns mids = 목솔기에서 잰 길이, spots = 그 자리(배에서 옆으로 간 길이 wide), slant = 앞뒤로 1만큼 갈 때 비스듬한 옷감을 따라가는 길이
 */
function legLine(rows, at, down, away, leg) {
  const line = new Float32Array(HALF + 1),
    spots = [];
  let long = 0,
    flat = 0,
    level = 0; // 다리 옆면에서 다리 가운데를 지나는 줄
  while (level < rows - 1 && at(level, (leg.side * 25 + COLS) % COLS, 0)[2] > leg.z + 0.002) level++;
  for (let k = 0; k <= HALF; k++) {
    const c = (leg.side * k + COLS) % COLS;
    let i = 0;
    while (i < rows - 1 && at(i, c, 0)[2] > leg.z + 0.002) i++;
    const p = at(i, c, 0);
    line[k] = down[i * COLS + c];
    spots.push({ x: Math.abs(p[0]), y: p[1], wide: Math.abs(away[level * COLS + c]) });
    const [a, b] = [Math.max(0, i - 8), Math.min(rows - 1, i + 8)];
    if (k > 3 && k < HALF / 2) {
      long += down[b * COLS + c] - down[a * COLS + c];
      flat += at(a, c, 0)[2] - at(b, c, 0)[2];
    }
  }
  return { mids: blur(line, HALF + 1, 1, 2, 0), spots, slant: clamp(long / flat, 1, 1.5) };
}
