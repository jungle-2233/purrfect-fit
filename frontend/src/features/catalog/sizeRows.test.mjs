// 실행: node --test src/features/catalog/sizeRows.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { sizeRows } from "./sizeRows.ts";

const labels = (...names) => sizeRows({ sizes: [], options: names.map((name) => ({ name })) }).map(({ sizeLabel }) => sizeLabel);

test("사이즈표가 있으면 그대로 쓴다", () => {
  const sizes = [{ sizeId: "m", sizeLabel: "M", chestCm: 41 }];
  assert.equal(sizeRows({ sizes, options: [{ name: "L" }] }), sizes);
});

test("사이즈표가 없으면 옵션에서 사이즈를 읽고 치수는 비운다", () => {
  assert.deepEqual(labels("[품절] S", "SM", "M", "XL", "2XL"), ["S", "SM", "M", "XL", "2XL"]);
  assert.deepEqual(labels("딥베이지 S", "딥베이지 M", "딥블랙 S"), ["S", "M"]);
  assert.equal(sizeRows({ sizes: [], options: [{ name: "S" }] })[0].chestCm, null);
});

test("사이즈를 알 수 없으면 빈 줄 하나를 준다", () => {
  assert.deepEqual(labels("1개"), ["—"]);
  assert.deepEqual(labels("레드", "그린"), ["—"]);
  assert.deepEqual(labels(), ["—"]);
});
