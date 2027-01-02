// 첫 화면 애니메이션에서 입는 옷이 어떤 강아지에게도 몸에 맞는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DOGS, readBody, tubeOf } from "../../../components/dog-3d/clothes/test-dogs.mjs";
import { withKind } from "../../../components/dog-3d/clothes/kinds.js";
import { createFitter, fitOutfit } from "./fitOutfit.ts";

const read = (folder) => {
  const item = JSON.parse(readFileSync(new URL(`../../../../public/${folder}/item.json`, import.meta.url)));
  return { item, sizeLabel: item.sizes[0].sizeLabel, baseUrl: "" };
};
const BEE = read("service-show/fleece-bee");
const HARNESS = read("product-clothes/harness-cotton-blue");
const HAT = read("product-clothes/headwear-party-pink-heart");
const sizeOf = ({ item, sizeLabel }) => item.sizes.find((size) => size.sizeLabel === sizeLabel);

const BODIES = [
  { neckCm: 14, chestCm: 22, backCm: 15 },
  { neckCm: 22, chestCm: 34, backCm: 24 },
  { neckCm: 37, chestCm: 50, backCm: 27 },
  { neckCm: 48, chestCm: 80, backCm: 62 },
];

test("꿀벌옷은 사이즈표보다 작거나 큰 강아지에게도 몸에 맞고 꼬리를 덮지 않는다", () => {
  for (const body of BODIES) {
    const size = sizeOf(fitOutfit(BEE, body));
    assert.ok(size.chestCm > body.chestCm && size.chestCm <= body.chestCm + 2, `가슴 ${body.chestCm}`);
    assert.ok(size.neckCm > body.neckCm && size.neckCm <= body.neckCm + 2, `목 ${body.neckCm}`);
    assert.ok(size.backCm <= body.backCm, `등 ${body.backCm}`);
  }
});

test("하네스는 범위에 드는 사이즈를 고르고, 없으면 가장 가까운 사이즈를 고른다", () => {
  const labels = [...BODIES, { neckCm: 26, chestCm: 32, backCm: 24 }].map((body) => fitOutfit(HARNESS, body).sizeLabel);
  assert.deepEqual(labels, ["XS", "XS", "SM", "L", "XS"]);
});

test("모자와, 치수를 모를 때의 옷은 그대로 둔다", () => {
  assert.equal(fitOutfit(HAT, BODIES[0]), HAT);
  assert.equal(fitOutfit(BEE, null), BEE);
});

test("치수가 그대로면 같은 옷을, 바뀌면 새로 맞춘 옷을 준다", () => {
  let body = BODIES[1];
  const fit = createFitter(() => body), first = fit(BEE);
  assert.equal(fit(BEE), first);
  body = { ...body };
  assert.equal(fit(BEE), first);
  body = BODIES[2];
  assert.notEqual(fit(BEE), first);
});

for (const id of ["curly-white", ...DOGS.filter((_, k) => k % 3 === 0)])
  test(`${id}: 맞춘 꿀벌옷이 만들어진다`, () => {
    const body = readBody(id), fitted = fitOutfit(BEE, body.fit.measured), item = withKind(fitted.item);
    for (const { pos } of tubeOf(body, item, item.sizes[0]).parts) assert.ok(pos.every(Number.isFinite));
  });
