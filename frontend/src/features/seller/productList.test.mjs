// 실행: node --test src/features/seller/productList.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 확장자 없는 "./categories"를 못 찾아서 .ts를 붙여 준다.
registerHooks({ resolve: (name, context, next) => next(name === "./categories" ? `${name}.ts` : name, context) });
const { filterProducts, needsSizeCheck, needsStock, parseStock, toStatusFilter } = await import("./productList.ts");

test("확인하거나 적을 사이즈만 할 일로 센다", () => {
  const statuses = ["needs_check", "by_hand", "reading", "saved", null];
  assert.deepEqual(statuses.filter((sizeStatus) => needsSizeCheck({ sizeStatus })), ["needs_check", "by_hand"]);
});

test("재고가 남았는데 일부러 품절로 둔 상품은 재고 채우기에 넣지 않는다", () => {
  assert.equal(needsStock({ saleStatus: "sold_out", stock: 0 }), true);
  assert.equal(needsStock({ saleStatus: "sold_out", stock: 3 }), false);
  assert.equal(needsStock({ saleStatus: "pending_review", stock: 0 }), false);
});

test("판매 상태와 검색어로 함께 거른다", () => {
  const product = { brand: "콩이네", categoryName: "의류·패션", categoryDetail: null };
  const products = [
    { ...product, name: "겨울 패딩", saleStatus: "on_sale" },
    { ...product, name: "겨울 신발", saleStatus: "sold_out" },
  ];
  assert.deepEqual(filterProducts(products, "sold_out", " 겨울 ").map(({ name }) => name), ["겨울 신발"]);
  assert.equal(filterProducts(products, "all", "콩이네").length, 2);
  assert.equal(filterProducts(products, "all", "패션").length, 2);
  assert.equal(toStatusFilter("없는 상태"), "all");
});

test("재고는 0부터 100,000까지의 정수만 받는다", () => {
  assert.deepEqual(["0", "1,200", "100000"].map(parseStock), [0, 1200, 100_000]);
  assert.deepEqual(["", "-1", "1.5", "100001", "열 개"].map(parseStock), [null, null, null, null, null]);
});
