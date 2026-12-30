import assert from "node:assert/strict";
import test from "node:test";
import { bagPickedPrices, bagTotal, checkedOption, firstPicks, optionToAdd, pickable, picksOption, previewOf, wearLabel } from "./bag.ts";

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
  assert.equal(optionToAdd([option("m", "m")], null), null);
});

test("사이즈가 없는 간식은 옵션이 하나일 때만 담는다", () => {
  assert.equal(optionToAdd([option("70g", null)], null)?.optionId, "70g");
  assert.equal(optionToAdd([option("70g", null, 0)], null), null);
  assert.equal(optionToAdd([option("chicken", null), option("salmon", null)], null), null);
});

test("확인이 필요한 상품은 옷도 고를 수 있지만 미리 골라 두지 않고, 품절은 고를 수 없다", () => {
  const snack = (productId, isSoldOut = false) => ({ productId, category: "snack", isSoldOut, size: { status: "not_applicable", recommendedSizeId: null, availability: null } });
  const result = { recommended: [snack("sold", true)], needsCheck: [snack("treat"), cloth("coat", null, null), snack("gone", true)] };
  assert.deepEqual(pickable(result).map(({ productId }) => productId), ["treat", "coat"]);
  assert.deepEqual(firstPicks({ result }), []);
  assert.deepEqual(firstPicks({ result: { recommended: [snack("a"), snack("b")] } }), ["a"]);
});

test("하네스와 신발처럼 사이즈를 판정하지 않는 추천 상품도 고를 수 있고, 옵션이 여러 개면 직접 골라야 담는다", () => {
  const item = (productId, category, isSoldOut = false) => ({ productId, category, isSoldOut, size: { status: "not_applicable", recommendedSizeId: null, availability: null } });
  const recommended = [item("harness", "outdoor"), item("bowl", "living"), item("shoes", "clothes"), item("gone", "outdoor", true),
    cloth("sold-size", "m", "sold_out"), cloth("coat", "m", "available")];
  assert.deepEqual(pickable({ recommended, needsCheck: [] }).map(({ productId }) => productId), ["harness", "bowl", "shoes", "coat"]);
  assert.deepEqual(recommended.filter(picksOption).map(({ productId }) => productId), ["harness", "bowl", "shoes", "gone"]);
  assert.deepEqual(firstPicks({ result: { recommended } }), ["coat"]);
  const options = [option("[품절] S", null, 0), option("L", null)];
  assert.equal(checkedOption(options, null), null);
  assert.equal(checkedOption(options, null, "L")?.optionId, "L");
});

test("확인이 필요한 옷은 사이즈를 직접 골라야 담고, 추천 사이즈나 하나뿐인 옵션만 미리 정한다", () => {
  const sizes = [option("S", "s"), option("M", "m"), option("L", "l", 0), option("모자", null)];
  assert.equal(checkedOption(sizes, null), null);
  assert.equal(checkedOption(sizes, null, "M")?.optionId, "M");
  assert.equal(checkedOption(sizes, null, "L"), null);
  assert.equal(checkedOption(sizes, "m")?.optionId, "M");
  assert.equal(checkedOption(sizes, "m", ""), null);
  assert.equal(checkedOption([option("FREE", "f")], null)?.optionId, "FREE");
});

test("담아 둔 금액과 고른 상품을 더해 무료배송까지 남은 금액을 센다", () => {
  assert.deepEqual(bagTotal(27000, [{ price: 16900 }], 50000), { inCart: 27000, picked: 16900, total: 43900, remaining: 6100, percent: 87.8 });
  assert.equal(bagTotal(39000, [{ price: 11000 }], 50000).remaining, 0);
  assert.equal(bagTotal(60000, [], 50000).percent, 100);
  assert.equal(bagTotal(0, [], 50000).remaining, 50000);
});

test("기존 조끼 옵션의 수량은 합계에 한 번만 반영하고 다른 옵션은 별도로 더한다", () => {
  const garment = cloth("vest", "m", "available");
  const m = { ...option("M", "m", 10), extraPrice: 1000 };
  const product = { productId: "vest", unitPrice: 38000, options: [m, option("L", "l", 10)] };
  const existing = { productId: "vest", option: "M", optionId: "M", quantity: 3 };
  assert.deepEqual(bagPickedPrices([garment], new Map(), [], [product]), [{ price: 39000 }]);
  assert.deepEqual(bagPickedPrices([garment], new Map(), [existing], [product]), []);
  assert.deepEqual(bagPickedPrices([garment], new Map(), [{ ...existing, selected: false }], [product]), [{ price: 117000 }]);
  assert.deepEqual(bagPickedPrices([garment], new Map([["vest", "L"]]), [existing], [product]), [{ price: 38000 }]);
});

test("옷은 입혀 보고, 먹는 상품은 먹여 보고, 나머지는 상세만 본다", () => {
  assert.deepEqual(["clothes", "food", "snack", "health", "outdoor"].map(previewOf), ["wear", "eat", "eat", "eat", null]);
});

test("3D 옷이 없으면 입혀보기를 숨기고, 만드는 중이면 준비 중으로 알리고, 모르면 눌러 볼 수 있게 둔다", () => {
  assert.deepEqual(["ready", "making", "none", undefined].map((status) => wearLabel(false, status)), ["입혀보기", "3D 준비 중", null, "입혀보기"]);
  assert.equal(wearLabel(true, "none"), "벗기기");
});

test("직접 고른 착용 옵션만 담고 색상 누락이나 품절이면 대체하지 않는다", () => {
  const options = [option("핑크 M", "m"), option("블루 M", "m"), option("핑크 L", "l", 0)];
  assert.equal(optionToAdd(options, "m", "블루 M"), options[1]);
  assert.equal(optionToAdd(options, "m"), null);
  assert.equal(optionToAdd(options, "m", "핑크 L"), null);
  assert.equal(optionToAdd(options, "m", "없는색 M"), null);
});

test("색상을 고른 옷과 추천 사료, 확인 후 선택한 간식은 각자 맞는 옵션으로 함께 담는다", () => {
  const food = { productId: "food", category: "food", isSoldOut: false, size: { recommendedSizeId: null } };
  const result = {
    recommended: [cloth("coat", "m", "available"), food],
    needsCheck: [{ ...food, productId: "snack", category: "snack" }],
  };
  const options = {
    coat: [option("핑크 M", "m"), option("블루 M", "m")],
    food: [option("1kg", null)],
    snack: [option("70g", null)],
  };
  const selections = new Map([["coat", "블루 M"]]);
  const chosen = pickable(result).map(({ productId, size }) =>
    optionToAdd(options[productId], size.recommendedSizeId, selections.get(productId))?.optionId);
  assert.deepEqual(chosen, ["블루 M", "1kg", "70g"]);
  assert.equal(optionToAdd(options.coat, "m", ""), null);
});
