// 뒷발로 긁을 때 다리가 옷을 뚫지 않게, 다리가 옷 바깥으로 얼마나 비켜야 하는지 잰다.
// 옷 모양은 그래픽 카드가 자세에 맞춰 움직이므로, 여기서는 왼쪽 겉면의 점을 조금만 골라 같은 뼈로 옮겨 본다.
import * as THREE from "three";

const CELL = 0.009; // 이만한(m) 칸마다 가장 바깥의 점 하나만 본다
const ROUND = 0.019; // 다리를 이만한(m) 공으로 본다. 뼈에서 털 속까지의 두께
const GAP = 0.004; // 숨 쉬고 출렁이는 옷에 닿지 않게 띄우는 길이(m)

const OWN = /^(thigh|shin|hmeta|hpaw)L$/; // 긁는 다리를 감싼 바지통은 다리와 함께 움직이므로 비킬 것이 아니다

/**
 * @param geometry 입은 옷(parcel.js)
 * @param names 뼈의 이름들
 * @param scale 강아지 크기
 * @returns { follow(motion) 지금 자세의 옷을 본다, push(점, 옆 방향) 그 점을 옆으로 밀어야 하는 길이(m). 옷에 안 닿으면 0 }
 */
export function besideCloth(geometry, names, scale) {
  const pos = geometry.attributes.position.array,
    bone = geometry.attributes.aBone.array,
    wgt = geometry.attributes.aWgt,
    cell = CELL * scale,
    outer = new Map();
  for (let i = 0; i < pos.length / 3; i++) {
    const [x, y, z] = pos.subarray(i * 3);
    if (!(x > 0) || OWN.test(names[bone[i * 4]])) continue; // 강아지의 왼쪽만. 긁는 발은 왼쪽 뒷발이다
    const key = `${Math.round(y / cell)},${Math.round(z / cell)}`,
      was = outer.get(key);
    if (was === undefined || x > pos[was * 3]) outer.set(key, i);
  }
  const points = [...outer.values()],
    placed = points.map(() => new THREE.Vector3()),
    round = ROUND * scale,
    at = new THREE.Vector3();

  /** 지금 자세에서 겉면의 점들이 있는 자리를 셈해 둔다 */
  function follow(motion) {
    points.forEach((i, n) => {
      const a = wgt.getX(i),
        b = wgt.getY(i);
      placed[n].set(0, 0, 0);
      [a, b, 1 - a - b].forEach((w, k) => {
        if (w < 0.01) return;
        const name = names[bone[i * 4 + k]];
        at.fromArray(pos, i * 3).sub(motion.rest[name]).applyMatrix4(motion.b[name].matrixWorld);
        placed[n].addScaledVector(at, w);
      });
    });
  }

  /** 공이 옷 겉면에 얹힐 때까지 side 쪽으로 밀어야 하는 길이 */
  function push(point, side) {
    let most = 0;
    for (const p of placed) {
      const out = at.copy(p).sub(point).dot(side),
        off = at.lengthSq() - out * out;
      if (off < round * round) most = Math.max(most, out + Math.sqrt(round * round - off) + GAP * scale);
    }
    return most;
  }
  return { follow, push };
}
