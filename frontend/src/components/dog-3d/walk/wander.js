// 접속하지 않은 친구 강아지가 스스로 다니는 규칙. 내 강아지(leader)가 뛰면 옆에서 같이 뛰고, 서 있으면 근처를 거닐거나 쉬거나 인사하러 간다.
// 길이는 모두 보통 강아지 기준(m)이고 unit(내 강아지 크기)만큼 늘리거나 줄인다. 그리는 일은 하지 않아서 화면 없이도 시험할 수 있다.
const LEASH = 2.3; // 내 강아지에게서 이보다 멀어지면 따라간다
const APART = 0.72; // 서로 이만큼은 떨어져서 선다
const RING = [0.85, 1.7]; // 거니는 자리가 내 강아지에게서 떨어진 거리
const SHY = 1.35; // 낯가리는 강아지는 이만큼 더 떨어져 있는다
const REST = [2.5, 6.5]; // 한자리에 있는 시간(초)
const ENOUGH = 0.3; // 화면에서 다른 강아지와 이만큼 떨어져 보이면 충분하다(화면 높이의 반 = 1)
const OVERLAP = 0.14; // 이보다 가까우면 내 강아지와 겹쳐 보인다
const HIDDEN = 3; // 화면 밖에 있거나 내 강아지와 겹쳐 보인 지 이만큼(초) 지나면 잘 보이는 곳으로 간다
const LEAD = 0.3; // 같이 뛸 때 내 강아지보다 조금 앞을 본다
/** 같이 뛸 때의 자리: 화면에서 내 강아지의 [오른쪽, 뒤쪽(카메라에서 먼 쪽)]. 화면을 기준으로 잡아야 어느 쪽으로 뛰어도 안 가려진다 */
const SLOTS = [[-0.95, 0.15], [0.95, 0.3], [-0.5, 1.05], [0.6, 1.3]];
const ACTS = ["nose", "yawn", "shake", "nose", "scratch"];
const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** 다른 강아지들과 겹치지 않는지 */
export const isClear = (spot, others, unit) => others.every((other) => between(spot, other) > APART * unit);

/** 내 강아지 둘레의 빈 자리 가운데 화면에서 다른 강아지와 가장 덜 겹치는 자리를 고른다. 없으면 null */
export function pickSpot({ leader, others, unit, isShy, roomAt, random }) {
  let best = null, most = -Infinity;
  for (let i = 0; i < 18; i++) {
    const a = random() * Math.PI * 2, far = mix(...RING, random()) * (isShy ? SHY : 1) * unit;
    const spot = { x: leader.x + Math.sin(a) * far, z: leader.z + Math.cos(a) * far };
    if (!isClear(spot, others, unit)) continue;
    const room = roomAt(spot, others);
    if (room > most) [best, most] = [spot, room];
    if (room >= ENOUGH) break; // 늘 가장 넓은 자리만 고르면 다들 같은 데로 몰린다
  }
  return best;
}

/**
 * @param index 몇 번째 친구인지. 같이 뛸 때의 자리가 정해진다
 * @param isShy 낯가리는 강아지인지. 더 떨어져 다니고 먼저 인사하러 가지 않는다
 */
export function createWanderer({ index, isShy = false, random = Math.random }) {
  const [side, back] = SLOTS[index % SLOTS.length];
  let mode = "rest", goal = null, wait = mix(0.5, 2.5, random()), hidden = 0, turn = index, isFast = false;

  function rest(me, target) {
    mode = "rest";
    wait = mix(...REST, random());
    goal = { x: me.x, z: me.z, yaw: Math.atan2(target.x - me.x, target.z - me.z) + (random() - 0.5) * 0.9 };
  }

  return {
    /** 처음 들어올 때처럼 정해진 자리로 뛰어가게 한다 */
    send(spot) { mode = "stroll"; goal = { ...spot, yaw: null }; isFast = true; },
    /**
     * 한 장면만큼 생각한다.
     * @param me 지금 자리 { x, z, yaw }
     * @param leader 내 강아지 { x, z, yaw, isRunning }
     * @param eye 카메라가 내 강아지의 어느 쪽에 있는지(라디안), wide = 화면이 좁아서 옆 자리를 줄이는 정도(0~1)
     * @param roomAt (자리, 강아지들) => 그 자리가 화면에서 그 강아지들과 떨어져 보이는 정도. 화면 밖이면 0보다 작다
     * @param others 나를 뺀 모든 강아지의 자리. 내 강아지도 들어 있다
     * @returns { x, z, yaw, fast, act } 갈 자리, 도착해서 볼 쪽(없으면 null), 뛸지, 지금 시작할 몸짓(없으면 null)
     */
    think(seconds, { me, leader, others, unit, eye, wide, roomAt, isBusy }) {
      const far = between(me, leader), room = LEASH * (isShy ? SHY : 1) * unit;
      hidden = roomAt(me, [leader]) > OVERLAP ? 0 : hidden + seconds;
      if (far > room || (leader.isRunning && far > 0.9 * unit && mode !== "join")) mode = "join";
      if (mode === "join") {
        const right = side * wide * (isShy ? SHY : 1), lead = leader.isRunning ? LEAD : 0, s = Math.sin(eye), c = Math.cos(eye);
        goal = { x: leader.x + (c * right - s * back + Math.sin(leader.yaw) * lead) * unit, z: leader.z + (-s * right - c * back + Math.cos(leader.yaw) * lead) * unit, yaw: null };
        const left = between(me, goal);
        if (!leader.isRunning && left < 0.3 * unit) rest(me, leader);
        return { ...goal, fast: leader.isRunning || left > 0.7 * unit, act: null };
      }
      if (mode === "stroll") {
        const left = between(me, goal);
        if (left < 0.08 * unit) rest(me, goal.face ?? leader);
        return { ...goal, fast: isFast && left > 0.4 * unit, act: null };
      }
      // 쉬는 중: 누가 바짝 다가오면 비켜 주고, 오래 안 보였으면 보이는 곳으로 온다
      goal ??= { x: me.x, z: me.z, yaw: null };
      if (isBusy) return { ...goal, fast: false, act: null };
      wait -= seconds;
      const isCrowded = others.some((other) => between(me, other) < (isShy && other === leader ? 0.9 : 0.42) * unit);
      if (wait > 0 && !isCrowded && hidden < HIDDEN) return { ...goal, fast: false, act: null };
      const dice = random();
      if (!isCrowded && hidden < HIDDEN && dice < 0.4) {
        wait = mix(...REST, random()) + 2;
        return { ...goal, fast: false, act: ACTS[turn++ % ACTS.length] };
      }
      const friend = others[Math.floor(random() * others.length)], a = Math.atan2(me.x - friend.x, me.z - friend.z);
      const near = { x: friend.x + Math.sin(a) * 0.66 * unit, z: friend.z + Math.cos(a) * 0.66 * unit };
      if (!isShy && !isCrowded && hidden < HIDDEN && dice > 0.8 && roomAt(near, [leader]) > OVERLAP * 1.4) {
        // 옆에 가서 마주 본다
        const spot = near;
        goal = { ...spot, yaw: null, face: { x: friend.x, z: friend.z } };
      } else {
        const spot = pickSpot({ leader, others, unit, isShy, roomAt, random });
        if (!spot) { wait = 1; return { ...goal, fast: false, act: null }; }
        goal = { ...spot, yaw: null };
      }
      hidden = 0;
      isFast = isCrowded || between(me, goal) > 1.3 * unit;
      mode = "stroll";
      return { ...goal, fast: isFast, act: null };
    },
  };
}

const BODY = 0.13, WIDE = 0.115; // 몸통을 앞뒤 두 개의 동그라미로 본다: 가운데에서 떨어진 거리와 반지름

/** 몸이 겹친 강아지들을 서로 밀어낸다. dogs = [{ at: { x, z, yaw }, size, weight 밀리는 정도(0이면 안 밀림) }] */
export function pushApart(dogs) {
  for (let i = 0; i < dogs.length; i++) for (let j = i + 1; j < dogs.length; j++) {
    const a = dogs[i], b = dogs[j], total = a.weight + b.weight;
    if (!total) continue;
    let px = 0, pz = 0, most = 0;
    for (const p of [1, -1]) for (const q of [1, -1]) {
      const dx = a.at.x + Math.sin(a.at.yaw) * p * BODY * a.size - b.at.x - Math.sin(b.at.yaw) * q * BODY * b.size;
      const dz = a.at.z + Math.cos(a.at.yaw) * p * BODY * a.size - b.at.z - Math.cos(b.at.yaw) * q * BODY * b.size;
      const d = Math.hypot(dx, dz) || 1e-4, over = WIDE * (a.size + b.size) - d;
      if (over > most) { most = over; px = dx / d; pz = dz / d; }
    }
    a.at.x += (px * most * a.weight) / total;
    a.at.z += (pz * most * a.weight) / total;
    b.at.x -= (px * most * b.weight) / total;
    b.at.z -= (pz * most * b.weight) / total;
  }
}
