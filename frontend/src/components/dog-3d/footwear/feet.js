// 네 발을 잰다: 발의 폭과 길이, 높이마다 다리의 가운데와 굵기, 높이마다 어느 뼈를 따라 움직이는지.
import { fitPos } from "../animated/fit.js";
import { mix } from "../headwear/head.js";

const LEGS = [
  { front: true, bones: ["foreL", "fmetaL", "fpawL"] },
  { front: true, bones: ["foreR", "fmetaR", "fpawR"] },
  { front: false, bones: ["shinL", "hmetaL", "hpawL"] },
  { front: false, bones: ["shinR", "hmetaR", "hpawR"] },
];
const ROWS = 24; // 바닥에서 신발 목 위까지 재는 줄 수

/**
 * @param dog { meta, skin: { pos, bone, wgt } }
 * @param f fitDog의 결과
 * @returns 발마다 { front, side(왼쪽 1, 오른쪽 -1), bones(뼈 번호 셋), long(발 길이), wide(발 폭의 절반), x·toe·heel(발의 가운데와 앞뒤 끝), leg(높이) => { x, z, rx, rz, w } }
 */
export function measureFeet(dog, f) {
  const { meta, skin } = dog,
    names = meta.bones.map((b) => b.name);
  return LEGS.map(({ front, bones }) => {
    const ids = bones.map((name) => names.indexOf(name)),
      at = ids.map((i) => fitPos(f, meta.bones[i].at)),
      points = [];
    for (let i = 0; i < skin.pos.length / 3; i++) {
      const w = [skin.wgt[i * 4] / 255, skin.wgt[i * 4 + 1] / 255],
        own = [0, 0, 0];
      w.push(Math.max(0, 1 - w[0] - w[1]));
      w.forEach((v, k) => {
        const leg = ids.indexOf(skin.bone[i * 4 + k]);
        if (leg >= 0) own[leg] += v;
      });
      if (own[0] + own[1] + own[2] > 0.6) points.push([fitPos(f, [skin.pos[i * 3], skin.pos[i * 3 + 1], skin.pos[i * 3 + 2]]), own]);
    }
    const joint = at[2][1], // 발가락 관절의 높이
      paw = points.filter(([p]) => p[1] < joint * 0.9).map(([p]) => p),
      range = (list, k) => [Math.min(...list.map((p) => p[k])), Math.max(...list.map((p) => p[k]))],
      [left, right] = range(paw, 0),
      [heel, toe] = range(paw, 2),
      long = toe - heel,
      top = long * 1.9,
      rows = [];
    for (let j = 0; j <= ROWS; j++) {
      const y = (j / ROWS) * top,
        near = points.filter(([p]) => Math.abs(p[1] - y) < top / ROWS);
      if (near.length < 12) {
        rows.push(null);
        continue;
      }
      const list = near.map(([p]) => p),
        [a, b] = range(list, 0),
        [c, d] = range(list, 2),
        w = [0, 1, 2].map((k) => near.reduce((sum, [, own]) => sum + own[k], 0));
      const all = w[0] + w[1] + w[2];
      rows.push({ x: (a + b) / 2, z: (c + d) / 2, rx: (b - a) / 2, rz: (d - c) / 2, w: w.map((v) => v / all) });
    }
    // 점이 모자란 줄은 가까운 줄로 채운다
    for (let j = 1; j <= ROWS; j++) rows[j] ??= rows[j - 1];
    for (let j = ROWS - 1; j >= 0; j--) rows[j] ??= rows[j + 1];
    const leg = (y) => {
      const t = Math.min(ROWS - 1e-6, Math.max(0, (y / top) * ROWS)),
        j = Math.floor(t),
        [a, b] = [rows[j], rows[j + 1]],
        k = t - j;
      return { x: mix(a.x, b.x, k), z: mix(a.z, b.z, k), rx: mix(a.rx, b.rx, k), rz: mix(a.rz, b.rz, k), w: a.w.map((v, i) => mix(v, b.w[i], k)) };
    };
    return { front, side: at[2][0] > 0 ? 1 : -1, bones: ids, joint, long, wide: (right - left) / 2, x: (left + right) / 2, toe, heel, leg };
  });
}
