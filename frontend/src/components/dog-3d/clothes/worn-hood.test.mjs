// 고개를 숙여도 머리에 쓴 모자가 몸판의 목솔기에서 벌어지지 않는지 본다. 벌어지면 그 사이로 목털이 나온다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Motion } from "../animated/motion.js";
import { rimsOf } from "./cloth-grid.js";
import { withKind } from "./kinds.js";
import { makeMoves } from "./moves.js";
import { pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";
import { finish } from "./turns.js";

const VEST = withKind(
  JSON.parse(readFileSync(new URL("../../../../public/dress-test/likalika-1650-cream/item.json", import.meta.url))),
);
const ITEM = { ...VEST, parts: { hood: { thickMm: 3, worn: true, color: "#808080" } } };
const OPEN = 0.006; // 솔기가 이보다(m) 더 벌어지면 털이 보인다

/** 뼈의 행렬(now)을 따라간 점 v의 자리. far = 거기서 더 옮긴 거리(서 있을 때의 좌표) */
function placeAt({ pos, bone, wgt }, { now, far }, v) {
  const share = [wgt[v * 3], wgt[v * 3 + 1], Math.max(0, 1 - wgt[v * 3] - wgt[v * 3 + 1])],
    at = [0, 1, 2].map((k) => pos[v * 3 + k] + far[v * 3 + k]);
  return [0, 1, 2].map((k) =>
    share.reduce((sum, w, q) => {
      const o = bone[v * 4 + q] * 12 + k * 4;
      return sum + w * (now[o] * at[0] + now[o + 1] * at[1] + now[o + 2] * at[2] + now[o + 3]);
    }, 0),
  );
}
const apart = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));

for (const id of DOGS)
  test(`${id}: 고개를 숙여도 모자가 목솔기에서 안 벌어진다`, () => {
    const fitted = readBody(id),
      { bones } = fitted.dog.meta,
      { scale, legs, measured } = fitted.fit,
      poser = new Motion(bones);
    poser.resize(
      bones.map((bone) => ({ ...bone, at: fitted.at(bone.at) })),
      scale,
      legs,
      fitted.at([0, 0.272, 0.285]),
    );
    const size = ITEM.sizes.find(({ chestCm }) => chestCm >= measured.chestCm) ?? ITEM.sizes.at(-1),
      { parts, rims, body } = tubeOf(fitted, ITEM, size),
      sewn = pack(body, parts),
      { lick } = finish(makeMoves(body, sewn, parts, rimsOf(sewn, rims), (pose) => poser.poseAt(pose))).poses,
      stand = (v) => [...sewn.pos.subarray(v * 3, v * 3 + 3)];
    let first = 0;
    const [cloth, seam] = [[], []];
    for (const { net, limb, sewnBy, cols, pos } of parts) {
      if (net && !limb) for (let v = 0; v < pos.length / 3; v++) cloth.push(first + v);
      if (sewnBy) for (let c = 0; c < cols; c++) seam.push(first + c);
      first += pos.length / 3;
    }
    assert.ok(seam.length, "모자가 없다");
    const worst = Math.max(
      ...seam.map((v) => {
        const at = stand(v),
          near = cloth.reduce((a, b) => (apart(stand(b), at) < apart(stand(a), at) ? b : a));
        return apart(placeAt(sewn, lick, v), placeAt(sewn, lick, near)) - apart(at, stand(near));
      }),
    );
    assert.ok(worst < OPEN * scale, `${((worst / scale) * 1000).toFixed(1)}mm 벌어진다`);
  });
