// 머리에 쓴 모자 둘레에서 얼굴 털이 모자 위로도 속으로도 길게 넘어가지 않는지 본다. 넘어가면 고개를 돌릴 때 지직거린다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeClothGrid, rimsOf } from "./cloth-grid.js";
import { faceHair } from "./face-hair.js";
import { withKind } from "./kinds.js";
import { pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";
import { BROW, CHIN } from "./worn-hood.js";

const VEST = withKind(
  JSON.parse(readFileSync(new URL("../../../../public/dress-test/likalika-1650-cream/item.json", import.meta.url))),
);
const ITEM = { ...VEST, parts: { hood: { thickMm: 3, worn: true, color: "#808080" } } };
const K = 9; // 털 한 올의 점
const LONG = 0.06; // 털의 길이(m)
const PAST = 0.02; // 얼굴 둘레 뒤로 이보다(m) 더 남으면 안 된다. 둘레 앞 6mm, 점 사이 7.5mm, 덮는 길이 7mm까지

for (const id of DOGS)
  test(`${id}: 이마 털은 모자를 쓰면 얼굴 둘레에서 끝난다`, () => {
    const fitted = readBody(id),
      { scale, measured } = fitted.fit,
      size = ITEM.sizes.find(({ chestCm }) => chestCm >= measured.chestCm) ?? ITEM.sizes.at(-1),
      { parts, rims, body } = tubeOf(fitted, ITEM, size),
      sewn = pack(body, parts),
      hood = faceHair(body, makeClothGrid(sewn, rimsOf(sewn, rims))),
      brow = body.at(BROW),
      chin = body.at(CHIN),
      len = LONG * scale;
    /** 이마에서 뒤로 눕고, 둘레를 지나는 곳의 높이가 up만큼(m) 다른 털 */
    const strand = (up) =>
      Float64Array.from({ length: K * 3 }, (_, i) => {
        const back = ((i / 3) | 0) / (K - 1);
        return [0, brow[1] + up * scale, brow[2] + 0.005 * scale - back * len][i % 3];
      });
    for (const up of [-0.012, 0.03]) {
      const left = (1 - hood.over(strand(up), K, 0.37, len, 1) / 255) * LONG;
      assert.ok(left < PAST + 0.005, `모자 ${up < 0 ? "속" : "위"}에 ${(left * 1000).toFixed(0)}mm 남는다`);
    }
    const beard = Float64Array.from({ length: K * 3 }, (_, i) =>
      [0, chin[1] - (((i / 3) | 0) / (K - 1)) * len, chin[2] + 0.02 * scale][i % 3]);
    assert.equal(hood.over(beard, K, 0.28, len, 1), 0, "턱 밑으로 늘어진 수염은 자르지 않는다");
    assert.ok(hood.within(body.at([0, 0.36, 0.16])), "정수리는 모자 속이다");
    assert.ok(!hood.within(body.at([0, 0.32, 0.28])), "코는 모자 밖이다");
  });
