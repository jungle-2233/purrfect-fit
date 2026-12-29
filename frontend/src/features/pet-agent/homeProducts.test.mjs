import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(name.slice(2) + ".ts", src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? name + ".ts" : name, context);
  },
});
const { fetchClosetProducts, fetchRecommendations } = await import("./api.ts");
const { pickHomeProducts, pickStageClothes } = await import("./homeProducts.ts");
const { products } = await import("../../entities/product/shopProducts.ts");
const { SAMPLE_CATALOG } = await import("../../entities/product/catalog.ts");
const { matchesTag, tagLabels, productTagNames } = await import("../../entities/product/tags.ts");
const { evaluateCatalog } = await import("./evaluator.ts");
hooks.deregister();

function evaluate(categoryTab, allergens = ["닭"], activeConditions = []) {
  return fetchRecommendations({
    pet: allergens === null ? null : {
      allergies: allergens.map(name => ({ name, code: null })),
      preferences: { like: [], dislike: [] },
    },
    categoryTab, activeConditions, pinnedIds: [], previousRecommendedIds: [],
    dismissedMismatchIds: [], scenarioId: "home",
  });
}

test("아이 미선택 시 모야펫 조끼의 등록가가 홈과 옷장에 표시되고 예산 판정에 반영된다", () => {
  const id = "c9422494-27a5-49c8-b730-18c170ac1c99";
  const home = pickHomeProducts(evaluate("all", null), "all");
  for (const items of [home, fetchClosetProducts("all")]) {
    const vest = items.find(item => item.productId === id);
    assert.equal(vest.price, 11900);
    assert.doesNotMatch(vest.sizeReason, /가격/);
  }
  const atPrice = evaluate("clothes", null, [{ kind: "budget", value: 11900 }]);
  assert.ok(atPrice.needsCheck.some(item => item.product.productId === id));
  const { excluded } = evaluate("clothes", null, [{ kind: "budget", value: 11899 }]);
  assert.ok(excluded.some(item => item.product.productId === id && item.conflictReasons.some(reason => reason.includes("예산 초과"))));
});

test("기본 옷 탭의 여섯 상품이 쇼핑몰에 같은 가격으로 한 번씩 등록된다", () => {
  const clothes = pickHomeProducts(evaluate("clothes"), "clothes");
  assert.deepEqual(clothes.map(item => item.productId), [
    "d489b7d8-5fcf-460a-9486-417548256161", "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", "88bc61b8-3e71-4d13-8ca3-655694bb7607",
    "39644be5-8709-4bcc-a28e-57fd3902bf53", "c9422494-27a5-49c8-b730-18c170ac1c99", "5047062e-0e8e-476c-be72-ea29012289c4",
  ]);
  for (const item of clothes) {
    const matches = products.filter(product => product.productId === item.productId);
    assert.deepEqual(matches.map(product => product.unitPrice), [item.price]);
  }
});

test("무대 아래에는 같은 브랜드를 두 벌까지만 받은 순서대로 일곱 벌 놓는다", () => {
  const ids = brands => pickStageClothes([...brands].map((brand, index) => ({ productId: `${brand}${index}`, brand })))
    .map(item => item.productId);
  assert.deepEqual(ids("AAABACBCDEF"), ["A0", "A1", "B3", "C5", "B6", "C7", "D8"]);
  assert.deepEqual(ids("AAAABAC"), ["A0", "A1", "B4", "C6", "A2", "A3", "A5"], "모자라면 건너뛴 옷을 뒤에 더한다");
  assert.deepEqual(ids("AAAAAAAAA"), ["A0", "A1", "A2", "A3", "A4", "A5", "A6"]);
  assert.deepEqual(ids("AAB"), ["A0", "A1", "B2"], "옷이 모자라면 있는 만큼만 놓는다");
  assert.deepEqual(ids(""), []);
});

test("연어는 추천하고 보유한 산양유와 닭 알레르기 간식은 구분해 제외한다", () => {
  const { recommended, excluded } = evaluate("snack");
  assert.ok(recommended.some(item => item.product.productId === "a0b5c680-d5bd-4dda-aabe-c6992958610e"));
  const milk = excluded.find(item => item.product.productId === "9a2c2ed3-1763-4c66-8560-1b4aca85c5db");
  const chicken = excluded.find(item => item.product.productId === "674e4aaf-8f21-45b7-940a-fd16489f09a6");
  assert.ok(milk.product.alreadyPurchased && !milk.isSafetyConflict);
  assert.ok(chicken.isSafetyConflict);
  assert.equal(chicken.product.price, 10425);
});

test("프로필 미등록, 알레르기 없음, 연어 알레르기에서도 기본 옷 6개의 순서가 같다", () => {
  const ids = allergens => pickHomeProducts(evaluate("clothes", allergens), "clothes").map(item => item.productId);
  const expected = ids(["닭"]);
  for (const allergens of [null, [], ["연어"]]) assert.deepEqual(ids(allergens), expected);
});

test("품절 연어 트릿은 추천에서 빼고 옷장에는 남긴다", () => {
  const id = "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf";
  assert.equal(products.find(item => item.productId === id).soldOut, true);
  for (const tab of ["all", "snack"]) {
    const result = evaluate(tab, []);
    assert.ok(!pickHomeProducts(result, tab).some(item => item.productId === id));
    assert.ok(!result.recommended.some(item => item.product.productId === id));
  }
  assert.ok(fetchClosetProducts("snack").some(item => item.productId === id));
});

test("기본 전체와 옷 탭의 의류가 일치하고 패딩은 옷장과 조건 검색에 남는다", () => {
  const all = evaluate("all");
  const ids = items => items.filter(item => item.category === "clothes").map(item => item.productId).sort();
  assert.deepEqual(ids(pickHomeProducts(all, "all")), ids(pickHomeProducts(evaluate("clothes"), "clothes")));
  for (const id of ["bc749f0d-e842-43b0-8378-7ebb9247f453", "9c9818a0-7221-4d4d-ae3a-21221d5ce66b"]) {
    assert.ok(ids(fetchClosetProducts("clothes")).includes(id));
    assert.ok(ids(pickHomeProducts(all)).includes(id));
  }
});

test("공통 상품은 쇼핑몰에 한 번씩 등록하고 판매 중인 상품만 한 번씩 판정한다", () => {
  const { recommended, needsCheck, excluded } = evaluate("all");
  const evaluated = [...recommended, ...needsCheck, ...excluded].map(item => item.product.productId);
  const ids = SAMPLE_CATALOG.map(item => item.productId);
  assert.equal(new Set(ids).size, ids.length);
  const available = products.filter(item => !item.soldOut).map(item => item.productId);
  assert.deepEqual(evaluated.sort(), ids.filter(id => available.includes(id)).sort());
  for (const id of ids) assert.equal(products.filter(item => item.productId === id).length, 1, id);
  assert.equal(products.find(item => item.productId === "d489b7d8-5fcf-460a-9486-417548256161").selected, "M");
  assert.equal(products.find(item => item.productId === "9a2c2ed3-1763-4c66-8560-1b4aca85c5db").selected, "15g×4p");
});

test("상품 태그 표시명과 취향 비교는 상품 코드만 사용한다", () => {
  assert.equal(productTagNames.size, 54);
  assert.deepEqual(tagLabels(["chicken", "thickness_thick", "waterproof"]), ["치킨", "두꺼움", "방수"]);
  for (const product of products) assert.equal(tagLabels(product.tags).length, product.tags.length);
  const matches = (tags, value, category = "clothes") => matchesTag({ tags, category }, value);
  assert.ok(matches(["lightweight"], "가벼운 옷"));
  assert.ok(!matches(["lightweight"], "가벼운 옷", "gear"));
  assert.ok(matches(["soft_texture"], "부드러운 간식", "snack"));
  assert.ok(matches(["rustling"], "바스락거리는 소리"));
  assert.ok(!matches(["no_leg_insertion"], "다리 끼움"));
  assert.ok(!matches([], "다리 끼우는 옷"));
  assert.ok(matches(["all_in_one"], "다리 끼우는 옷"));
  assert.ok(matches(["all_in_one", "no_leg_insertion"], "다리 끼우는 옷"));
});

test("다리 끼움 비선호는 올인원 충돌을 우선하고 미확인 상품은 단정하지 않는다", () => {
  const evaluateTags = (tags, activeConditions = []) => evaluateCatalog({
    catalog: [{ ...SAMPLE_CATALOG[0], category: "clothes", tags, sizeVerdict: "fit",
      alreadyPurchased: false, price: 100, unknownIngredients: [] }],
    pet: { allergies: [], preferences: { like: [], dislike: ["다리 끼우는 옷"] } },
    categoryTab: "all", activeConditions, pinnedIds: [], previousRecommendedIds: [],
    dismissedMismatchIds: [], scenarioId: "home",
  });
  for (const tags of [["all_in_one"], ["leg_insertion"], ["all_in_one", "no_leg_insertion"]]) {
    const [item] = evaluateTags(tags).excluded;
    assert.deepEqual(item.conflictReasons, ["비선호 요소 포함: 다리 끼우는 옷"]);
    assert.deepEqual(item.reasons, []);
  }
  assert.ok(evaluateTags(["no_leg_insertion"]).recommended[0].reasons.includes("다리 끼움 없음"));
  assert.ok(!evaluateTags([]).recommended[0].reasons.includes("다리 끼움 없음"));

  const chat = [{ kind: "dislike_fit", value: "다리 끼움" }];
  const [match] = evaluateTags(["no_leg_insertion"], chat).recommended;
  assert.deepEqual(match.reasons.slice(0, 2), ["다리 끼움 없음", match.product.sizeReason]);
  const [conflict] = evaluateTags(["leg_insertion"], chat).excluded;
  assert.deepEqual(conflict.conflictReasons, ["비선호 요소 포함: 다리 끼움"]);
});
