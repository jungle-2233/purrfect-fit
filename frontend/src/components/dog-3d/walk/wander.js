// 친구 강아지가 처음 서는 자리를 고르고, 몸이 겹친 강아지들을 밀어낸다. 보호자가 없는 강아지가 어디로 거니는지는 서버가 정한다(backend/app/walks/play.py).
// 길이는 모두 보통 강아지 기준(m)이고 unit(내 강아지 크기)만큼 늘리거나 줄인다. 그리는 일은 하지 않아서 화면 없이도 시험할 수 있다.
const APART = 0.72; // 서로 이만큼은 떨어져서 선다
const RING = [0.85, 1.7]; // 처음 들어와 서는 자리가 내 강아지에게서 떨어진 거리
const SHY = 1.35; // 낯가리는 강아지는 이만큼 더 떨어져 있는다
const ENOUGH = 0.3; // 화면에서 다른 강아지와 이만큼 떨어져 보이면 충분하다(화면 높이의 반 = 1)
const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** 다른 강아지들과 겹치지 않는지 */
export const isClear = (spot, others, unit) => others.every((other) => between(spot, other) > APART * unit);

/** around의 둘레의 빈 자리 가운데 화면에서 다른 강아지와 가장 덜 겹치는 자리를 고른다. 없으면 null */
export function pickSpot({ around, ring = RING, others, unit, isShy, roomAt = () => 1, random }) {
  let best = null, most = -Infinity;
  for (let i = 0; i < 18; i++) {
    const a = random() * Math.PI * 2, far = mix(...ring, random()) * (isShy ? SHY : 1) * unit;
    const spot = { x: around.x + Math.sin(a) * far, z: around.z + Math.cos(a) * far };
    if (!isClear(spot, others, unit)) continue;
    const room = roomAt(spot, others);
    if (room > most) [best, most] = [spot, room];
    if (room >= ENOUGH) break; // 늘 가장 넓은 자리만 고르면 다들 같은 데로 몰린다
  }
  return best;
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
