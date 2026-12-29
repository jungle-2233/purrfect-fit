// 실행: node --test src/entities/product/wornProduct.test.mjs
// 상품 상세를 다녀오거나 새로고침해도 고른 색상과 사이즈가 남는지 본다.
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

const KEY = "purrfect-fit-worn-product";
const saved = new Map();
globalThis.sessionStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: (key) => saved.delete(key),
};
globalThis.window = new EventTarget();

let visits = 0;
/** 새로고침한 것처럼 처음부터 다시 읽는다 */
const reload = () => import(`./wornProduct.ts?visit=${visits++}`);
const read = () => JSON.parse(saved.get(KEY) ?? "null");

beforeEach(() => saved.clear());

test("새로고침한 뒤에 사이즈를 바꿔도 고른 색상이 남는다", async () => {
  const first = await reload();
  first.wearProduct("mustang");
  first.pickWornOption({ color: "핑크" });
  const second = await reload();
  second.pickWornOption({ sizeLabel: "L" });
  assert.deepEqual(read(), { productId: "mustang", color: "핑크", sizeLabel: "L" });
});

test("다른 상품을 입으면 색상과 사이즈를 새로 고른다", async () => {
  const { wearProduct, pickWornOption } = await reload();
  wearProduct("mustang");
  pickWornOption({ color: "핑크", sizeLabel: "L" });
  wearProduct("padding");
  assert.deepEqual(read(), { productId: "padding", color: null, sizeLabel: null });
});

test("벗으면 지우고, 벗은 채로는 색상을 고르지 못한다", async () => {
  const { wearProduct, pickWornOption } = await reload();
  wearProduct("mustang");
  wearProduct(null);
  pickWornOption({ color: "핑크" });
  assert.equal(read(), null);
});

test("저장한 글이 깨졌거나 예전 모양이면 벗은 모습으로 시작한다", async () => {
  for (const broken of ["mustang", "{", "[]", '{"productId":3}']) {
    saved.set(KEY, broken);
    const { pickWornOption } = await reload();
    pickWornOption({ color: "핑크" });
    assert.equal(saved.get(KEY), broken);
  }
});
