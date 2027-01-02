import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context) });
const { bagPickedPrices, bagTotal, canWear, cardTap, checkedOption, firstPicks, nextWorn, optionToAdd, pickable, picksOption, previewOf, sizedOption, tastedIn, wearLabel } = await import("./bag.ts");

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
  const preview = category => previewOf({ category, productId: "x" });
  assert.deepEqual(["clothes", "food", "snack", "health", "outdoor"].map(preview), ["wear", "eat", "eat", "eat", null]);
});

test("3D가 준비된 하네스는 옷처럼 입혀 보고, 같은 산책·외출 상품인 이동가방은 입히지 않는다. 옵션은 지금처럼 직접 고른다", () => {
  const harness = { ...cloth("d964b07c-392f-51a8-87d5-2221fc47a69a", "xs", "available"), category: "outdoor" };
  assert.equal(previewOf(harness), "wear");
  assert.equal(previewOf({ ...harness, productId: "carrier" }), null);
  assert.ok(picksOption(harness));
  assert.deepEqual(firstPicks({ result: { recommended: [harness] } }), []); // 누르기 전에는 골라 두지 않는다
});

test("3D 옷이 없으면 고르기만 하고, 만드는 중이면 준비 중으로 알리고, 모르면 입혀 볼 수 있게 둔다", () => {
  assert.deepEqual(["ready", "making", "none", undefined].map((status) => wearLabel(false, status)), ["", "3D 준비 중", null, ""]);
  assert.equal(wearLabel(true, "none"), "입는 중");
  assert.deepEqual(["ready", "making", "none", undefined].map((status) => canWear(status, false)), [true, false, false, true]);
  assert.deepEqual(["ready", "making", "none", undefined].map((status) => canWear(status, true)), [true, false, false, false]); // 모르는 옷 때문에 입던 옷을 벗기지 않는다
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

test("카드를 누르면 고르면서 입히고, 다시 누르면 푼다", () => {
  const tap = (isPicked, isOn, { canPreview = true, isUntried = false } = {}) => cardTap({ isPicked, isOn, canPreview, isUntried });
  assert.deepEqual(tap(false, false), { pick: true, preview: true });
  assert.deepEqual(tap(true, true), { pick: true, preview: true });
  assert.deepEqual(tap(true, false), { pick: true, preview: false }); // 다른 옷을 입고 있으면 선택만 푼다
  assert.deepEqual(tap(true, false, { isUntried: true }), { pick: false, preview: true }); // 자동으로 골라 둔 상품은 입히거나 먹인다
  assert.deepEqual(tap(false, true), { pick: true, preview: false }); // 이미 입은 옷은 고르기만 한다
  assert.deepEqual(tap(false, false, { canPreview: false }), { pick: true, preview: false });
  assert.deepEqual(tap(true, false, { canPreview: false, isUntried: true }), { pick: true, preview: false }); // 입힐 수 없으면 푼다
});

test("답변이 새로 오면 먹여 본 음식의 기록을 비운다", () => {
  const first = { recommended: [], needsCheck: [] }, tasted = { result: first, ids: ["snack"] };
  assert.deepEqual(tastedIn(tasted, first), ["snack"]); // 같은 답변에서 다시 누르면 선택을 푼다
  assert.deepEqual(tastedIn(tasted, { ...first }), []); // 새 답변에서 또 골라져 있으면 먼저 먹인다
});

test("입던 옷을 풀면 남은 옷 중 마지막에 누른 옷을 입힌다", () => {
  assert.equal(nextWorn(["a", "b", "c"], ["b", "a", "c"], "c"), "a");
  assert.equal(nextWorn(["a", "c"], ["c"], "c"), "a"); // 자동으로 골라 둔 옷
  assert.equal(nextWorn(["c"], ["a", "c"], "c"), null);
});

test("입어 본 사이즈로 담고, 그 사이즈를 살 수 없으면 추천 사이즈를 대신 담지 않는다", () => {
  const sizes = ["s", "m", "l"].map(sizeId => ({ sizeId, sizeLabel: sizeId.toUpperCase() }));
  const coat = { sizes, options: [option("[품절] S", "s", 0), option("M (3kg)", "m"), option("L (5kg)", "l")] };
  assert.equal(sizedOption(coat, "m")?.name, "M (3kg)");
  assert.equal(sizedOption(coat, "m", "L")?.name, "L (5kg)");
  assert.equal(sizedOption(coat, "m", "S"), null);
  assert.equal(sizedOption(coat, "m", "XL"), null);
  assert.equal(sizedOption(coat, null), null); // 확인이 필요한 옷은 고르기 전에 정하지 않는다
  assert.equal(sizedOption(coat, null, "M", "L (5kg)")?.name, "M (3kg)"); // 카드에서 L을 고른 뒤 M을 입혔다
  const colors = { sizes, options: [option("블랙 M", "m"), option("화이트 M", "m")] };
  assert.equal(sizedOption(colors, null, "M", "화이트 M")?.name, "화이트 M");
  const shoes = { sizes, options: [option("레드 도트 S (813150149)", null), option("레드 도트 M (813150150)", null)] };
  assert.equal(sizedOption(shoes, null, "M")?.name, "레드 도트 M (813150150)");
  assert.equal(sizedOption({ sizes: [], options: [option("소", null), option("대", null)] }, null, "M", "대")?.name, "대");
  assert.equal(sizedOption({ sizes: [], options: [option("단품", null)] }, null, "L")?.name, "단품");
});
