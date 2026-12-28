import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { estimatedArrival, receiptDog, receiptLabel, receiptProducts } from "./receiptProducts.ts";

test("사진은 상품별로 한 번만 표시하고 선택한 옵션은 모두 표시한다", () => {
  const first = { productId: "a", name: "상품", imageUrl: "/a.png", option: "S", quantity: 5 };
  const other = { ...first, productId: "b", imageUrl: "/b.png", quantity: 2 };
  const items = [first, { ...first, option: "M", quantity: 1 }, other];
  assert.deepEqual(receiptProducts(items), [first, other]);
  assert.deepEqual(items.map(receiptLabel), ["상품 S · 5개", "상품 M", "상품 S · 2개"]);
});

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { products } = await import("../../entities/product/shopProducts.ts");

const snowpop = { productId: "d489b7d8-5fcf-460a-9486-417548256161", name: "스노우팝", option: "M" };
const salmon = { productId: "a0b5c680-d5bd-4dda-aabe-c6992958610e", name: "더리얼 필렛 연어 20g", option: "20g" };

test("도착 예정일은 한국 주문일 기준 3일 뒤이며 연도를 넘길 수 있다", () => {
  assert.equal(estimatedArrival("2026-12-22T14:59:59Z"), "12월 25일(금)");
  assert.equal(estimatedArrival("2026-12-22T15:00:00Z"), "12월 26일(토)");
  assert.equal(estimatedArrival("2026-12-29T15:00:00Z"), "1월 2일(토)");
  assert.equal(estimatedArrival("invalid"), null);
});

test("옷만 또는 간식과 함께 주문하면 해당 옷을 입은 콩이를 표시한다", () => {
  const floral = { productId: "c9422494-27a5-49c8-b730-18c170ac1c99", name: "꽃무늬 조끼" };
  for (const { productId } of [snowpop, floral]) {
    assert.ok(products.some(product => product.productId === productId), productId);
  }
  assert.equal(receiptDog([snowpop]).src, "/order/kong-snowpop.png");
  assert.deepEqual(receiptDog([salmon, snowpop]), receiptDog([snowpop]));
  assert.equal(receiptDog([floral, snowpop]).src, "/order/kong-floral.png");
});

test("간식만 주문하거나 착용 이미지가 없으면 기본 콩이를 표시한다", () => {
  assert.equal(receiptDog([salmon]).src, "/figma-1223/kong-front.png");
  assert.equal(receiptDog([{ productId: "unknown" }]).src, "/figma-1223/kong-front.png");
});

test("사이즈는 표시하고 상품명에 있는 용량과 단일 상품 문구는 반복하지 않는다", () => {
  assert.equal(receiptLabel(snowpop), "스노우팝 M");
  assert.equal(receiptLabel(salmon), salmon.name);
  assert.equal(receiptLabel({ name: "간식", option: "단일 상품" }), "간식");
});

test("같은 옵션을 두 개 이상 주문하면 옵션 문구를 생략해도 수량은 표시한다", () => {
  assert.equal(receiptLabel({ ...snowpop, quantity: 1 }), "스노우팝 M");
  assert.equal(receiptLabel({ ...snowpop, quantity: 5 }), "스노우팝 M · 5개");
  assert.equal(receiptLabel({ ...salmon, quantity: 2 }), `${salmon.name} · 2개`);
  assert.equal(receiptLabel({ name: "간식", option: "단일 상품", quantity: 3 }), "간식 · 3개");
});

test("상품명 끝의 일부만 옵션과 같으면 선택한 옵션을 표시한다", () => {
  assert.equal(receiptLabel({ name: "PREMIUM", option: "M" }), "PREMIUM M");
  assert.equal(receiptLabel({ name: "조끼 XL", option: "L" }), "조끼 XL L");
  assert.equal(receiptLabel({ name: "간식 120g", option: "20g" }), "간식 120g 20g");
  assert.equal(receiptLabel({ name: "조끼\nM", option: "M" }), "조끼\nM");
});
