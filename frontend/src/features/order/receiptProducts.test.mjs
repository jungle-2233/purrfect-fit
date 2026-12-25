import assert from "node:assert/strict";
import test from "node:test";
import { estimatedArrival, receiptDog, receiptLabel, receiptProducts } from "./receiptProducts.ts";

test("수량과 옵션이 달라도 상품별로 첫 번째 섬네일과 이름만 표시한다", () => {
  const first = { productId: "a", name: "상품", imageUrl: "/a.png", option: "S", quantity: 5 };
  const other = { ...first, productId: "b", imageUrl: "/b.png", quantity: 2 };
  const items = [first, { ...first, option: "M", quantity: 1 }, other];
  assert.deepEqual(receiptProducts(items), [first, other]);
  assert.equal(items.length, 3);
});

const snowpop = { productId: "prod-baileypet-snowpop", name: "스노우팝", option: "M" };
const salmon = { productId: "prod-thereal-salmon", name: "더리얼 필렛 연어 20g", option: "20g" };

test("도착 예정일은 한국 주문일 기준 3일 뒤이며 연도를 넘길 수 있다", () => {
  assert.equal(estimatedArrival("2026-12-22T15:00:00Z"), "12월 26일(토)");
  assert.equal(estimatedArrival("2026-12-29T15:00:00Z"), "1월 2일(토)");
  assert.equal(estimatedArrival("invalid"), null);
});

test("옷만 또는 간식과 함께 주문하면 해당 옷을 입은 콩이를 표시한다", () => {
  assert.equal(receiptDog([snowpop]).src, "/order/kong-snowpop.png");
  assert.deepEqual(receiptDog([salmon, snowpop]), receiptDog([snowpop]));
  const floral = { productId: "prod-moyapet-vest", name: "꽃무늬 조끼" };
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
