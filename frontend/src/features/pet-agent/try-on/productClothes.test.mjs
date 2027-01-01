// 실행: node --test src/features/pet-agent/try-on/productClothes.test.mjs
// 사이트에서 파는 옷의 3D 자료가 빠짐없이 있고, 실제 강아지에게 입힐 수 있는지 본다.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { FOOTWEAR } from "../../../components/dog-3d/footwear/items.js";
import { HEADWEAR } from "../../../components/dog-3d/headwear/items.js";
import { withKind } from "../../../components/dog-3d/clothes/kinds.js";
import { makeHarness } from "../../../components/dog-3d/clothes/harness.js";
import { readBody, tubeOf } from "../../../components/dog-3d/clothes/test-dogs.mjs";
import { finish } from "../../../components/dog-3d/clothes/turns.js";

const FOLDER = new URL("../../../../public/product-clothes/", import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, FOLDER)));
const index = readJson("index.json");
const body = readBody("shiba");
const partsOf = (item, size) => (item.templateType === "harness" ? finish(makeHarness(body, item, size)) : tubeOf(body, item, size)).parts;

test("적어 둔 폴더와 실제 폴더가 같다", () => {
  const listed = Object.values(index).flatMap((colors) => colors.map(({ folder }) => folder));
  const made = readdirSync(FOLDER, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.deepEqual(listed.toSorted(), made.map(({ name }) => name).toSorted());
});

for (const [productId, colors] of Object.entries(index)) {
  test(`${readJson(`${colors[0].folder}/item.json`).name}: 색상마다 자료가 있고 모든 사이즈가 만들어진다`, () => {
    for (const { folder, color, hex } of colors) {
      const item = readJson(`${folder}/item.json`);
      assert.equal(item.productId, productId);
      assert.equal(item.color, color);
      assert.match(hex, /^#[0-9a-f]{6}$/);
      // 모자·신발은 옷 무늬 대신 목록(items.js)의 id로 만든다. 만들어지는지는 headwear.test.mjs와 footwear.test.mjs가 본다
      // 첫 화면의 옷 목록은 폴더 이름을 보고 모자와 신발을 뺀다(productClothes.ts의 fetchPreparedIds)
      assert.equal(/^(head|foot)wear-/.test(folder), Boolean(item.headwear || item.footwear), folder);
      if (item.headwear) assert.ok(HEADWEAR.some(({ id }) => id === item.headwear), item.headwear);
      else if (item.footwear) assert.ok(FOOTWEAR.some(({ id }) => id === item.footwear), item.footwear);
      else assert.ok(existsSync(new URL(`${folder}/${item.textureUrl}`, FOLDER)));
      assert.ok(item.sizes.every(({ sizeLabel }) => sizeLabel));
    }
    const { headwear, footwear } = readJson(`${colors[0].folder}/item.json`);
    if (headwear || footwear) return;
    const item = withKind(readJson(`${colors[0].folder}/item.json`));
    for (const size of item.sizes)
      for (const { pos } of partsOf(item, size)) assert.ok(pos.length > 0 && pos.every(Number.isFinite));
  });
}
