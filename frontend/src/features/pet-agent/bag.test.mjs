import assert from "node:assert/strict";
import test from "node:test";
import { bagTotal, firstPicks, optionToAdd, previewOf } from "./bag.ts";

const cloth = (productId, recommendedSizeId, availability) => ({
  productId, category: "clothes", isSoldOut: false, size: { status: "fit", recommendedSizeId, availability },
});
const option = (optionId, sizeId, stock = 1) => ({ optionId, sizeId, stock, name: optionId, extraPrice: 0 });

test("처음에는 바로 담을 수 있는 맨 위 옷 한 벌만 고른다", () => {
  const recommended = [cloth("a", null, null), cloth("b", "m", "sold_out"), cloth("c", "m", "available"), cloth("d", "m", "available")];
  assert.deepEqual(firstPicks({ result: { recommended } }), ["c"]);
  assert.deepEqual(firstPicks({ result: null }), []);
  assert.deepEqual(firstPicks(null), []);
});

test("다른 상품군이나 품절 상품에는 추천 사이즈로 담기를 적용하지 않는다", () => {
  const available = cloth("coat", "m", "available");
  const recommended = [
    { ...available, category: "living", productId: "bowl" },
    { ...available, isSoldOut: true, productId: "sold" },
    available,
  ];
  assert.deepEqual(firstPicks({ result: { recommended } }), ["coat"]);
});

test("추천 사이즈의 옵션이 하나이고 재고가 있을 때만 담는다", () => {
  assert.equal(optionToAdd([option("s", "s"), option("m", "m")], "m")?.optionId, "m");
  assert.equal(optionToAdd([option("m", "m", 0)], "m"), null);
  assert.equal(optionToAdd([option("m-red", "m"), option("m-blue", "m")], "m"), null);
  assert.equal(optionToAdd([option("one", null)], null), null);
});

test("담아 둔 금액과 고른 상품을 더해 무료배송까지 남은 금액을 센다", () => {
  assert.deepEqual(bagTotal(27000, [{ price: 16900 }], 50000), { inCart: 27000, picked: 16900, total: 43900, remaining: 6100, percent: 87.8 });
  assert.equal(bagTotal(39000, [{ price: 11000 }], 50000).remaining, 0);
  assert.equal(bagTotal(60000, [], 50000).percent, 100);
  assert.equal(bagTotal(0, [], 50000).remaining, 50000);
});

test("옷은 입혀 보고, 먹는 상품은 먹여 보고, 나머지는 상세만 본다", () => {
  assert.deepEqual(["clothes", "food", "snack", "health", "outdoor"].map(previewOf), ["wear", "eat", "eat", "eat", null]);
});

test("직접 고른 착용 옵션만 담고 색상 누락이나 품절이면 대체하지 않는다", () => {
  const options = [option("핑크 M", "m"), option("블루 M", "m"), option("핑크 L", "l", 0)];
  assert.equal(optionToAdd(options, "m", "블루 M"), options[1]);
  assert.equal(optionToAdd(options, "m"), null);
  assert.equal(optionToAdd(options, "m", "핑크 L"), null);
  assert.equal(optionToAdd(options, "m", "없는색 M"), null);
});
