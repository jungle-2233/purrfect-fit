// 핥을 때는 앞다리가 몸 쪽으로 뻗어 소매가 눌린다. 그래도 소매가 몸판 속으로 말려 들어가지 않는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Motion } from "../animated/motion.js";
import { rimsOf } from "./cloth-grid.js";
import { AROUND } from "./edge.js";
import { withKind } from "./kinds.js";
import { makeMoves } from "./moves.js";
import { pack } from "./pack.js";
import { readBody, tubeOf } from "./test-dogs.mjs";
import { finish } from "./turns.js";

const item = withKind(
  JSON.parse(readFileSync(new URL("../../../../public/dress-test/kind-tee/item.json", import.meta.url))),
);

/** 서 있을 때 소매가 솔기보다 이만큼(m)은 내려와 있는 곳만 본다 */
const LONG = 0.004;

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

for (const [dog, name] of [
  ["shiba", "시바견"],
  ["pug", "퍼그"],
  ["chihuahua", "치와와"],
])
  test(`${name}: 핥을 때도 소매 끝이 솔기보다 다리 아래쪽에 있다`, () => {
    const fitted = readBody(dog),
      { bones } = fitted.dog.meta,
      { scale, legs } = fitted.fit,
      poser = new Motion(bones);
    poser.resize(
      bones.map((bone) => ({ ...bone, at: fitted.at(bone.at) })),
      scale,
      legs,
      fitted.at([0, 0.272, 0.285]),
    );
    for (const size of item.sizes.slice(-3)) {
      const { parts, rims, body = fitted } = tubeOf(fitted, item, size),
        sewn = pack(body, parts),
        { lick } = finish(
          makeMoves(body, sewn, parts, rimsOf(sewn, rims), (pose) => poser.poseAt(pose)),
        ).poses;
      // 소매는 둘레가 AROUND칸인 옷감이다
      let [first, worst] = [0, Infinity];
      for (const { net, cols, rows, pos } of parts) {
        if (net && cols === AROUND + 1) {
          const o = bones.findIndex((bone) => bone.name === (pos[0] > 0 ? "foreL" : "foreR")) * 12,
            down = (v) => placeAt(sewn, lick, v).reduce((sum, x, k) => sum - x * lick.now[o + k * 4 + 1], 0); // 다리를 따라 내려온 거리
          for (let c = 0; c < cols; c++) {
            const [seam, end] = [first + cols + c, first + (rows - 3) * cols + c];
            // 강아지보다 훨씬 큰 옷은 서 있을 때부터 몸판이 소매 끝까지 처져 있다. 그런 곳은 보지 않는다
            if (pos[(cols + c) * 3 + 1] - pos[((rows - 3) * cols + c) * 3 + 1] > LONG * scale)
              worst = Math.min(worst, (down(end) - down(seam)) / scale);
          }
        }
        first += pos.length / 3;
      }
      assert.ok(worst > LONG, `${size.sizeLabel}: ${(worst * 1000).toFixed(1)}mm`);
    }
  });
