// 실행: node --test src/features/pet-agent/firstProducts.test.mjs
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
const { dogKey, pickTab, toHomeProduct } = await import("./firstProducts.ts");
const { emptyHomeText, shortName } = await import("./homeProducts.ts");
hooks.deregister();

const item = (tab, n, more = {}) => ({ productId: `${tab}${n}`, name: "상품", brand: "브랜드", tab, price: 1000, imageUrl: "https://x/p.jpg", isShoes: false, check: null, missingDogParts: [], ...more });
const many = (tab, count) => Array.from({ length: count }, (_, n) => toHomeProduct(item(tab, n)));
const ids = (products) => products.map(({ productId }) => productId);

test("종류마다 버튼과 사진 맞춤을 정하고, 확인할 것은 그대로 옮긴다", () => {
  const labels = ["clothes", "harness", "food", "snack", "gear"].map((tab) => toHomeProduct(item(tab, 0)).actionLabel);
  assert.deepEqual(labels, ["입혀보기", "입혀보기", "먹여보기", "먹여보기", "자세히 보기"]);
  const shoes = toHomeProduct(item("gear", 0, { isShoes: true, check: "맞는 사이즈 품절" }));
  assert.equal(shoes.actionLabel, "신겨보기");
  assert.equal(shoes.check, "맞는 사이즈 품절");
  assert.equal(toHomeProduct(item("food", 0)).imageFit, "contain");
});

test("종류 탭은 서버가 준 순서 그대로 그 종류만 보여 준다", () => {
  const products = [...many("snack", 2), ...many("clothes", 3)];
  assert.deepEqual(ids(pickTab(products, "clothes")), ["clothes0", "clothes1", "clothes2"]);
  assert.deepEqual(pickTab(products, "food"), []);
});

test("전체 탭은 종류를 번갈아 놓고, 모자란 종류는 건너뛴다", () => {
  const products = [...many("gear", 12), ...many("clothes", 12), ...many("harness", 1), ...many("snack", 12)];
  const all = ids(pickTab(products, "all"));
  assert.deepEqual(all.slice(0, 7), ["clothes0", "harness0", "clothes1", "snack0", "gear0", "clothes2", "clothes3"]);
  assert.equal(all.length, 8 + 1 + 4 + 4);
  assert.equal(new Set(all).size, all.length);
  assert.equal(products.length, 37); // 받아 둔 목록은 그대로다
});

test("치수나 알레르기가 바뀌면 받아 둔 추천을 다시 쓰지 않는다", () => {
  const dog = { petId: "a", name: "콩이", chestCm: 30, allergies: [], preferences: { like: [], dislike: [] } };
  assert.equal(dogKey(dog), dogKey({ ...dog, name: "콩" }));
  assert.notEqual(dogKey(dog), dogKey({ ...dog, chestCm: 31 }));
  assert.notEqual(dogKey(dog), dogKey({ ...dog, allergies: [{ code: "chicken", name: "닭" }] }));
});

test("먹는 상품이 없을 때 알레르기를 모르면 등록하라고 알려 준다", () => {
  assert.match(emptyHomeText({ name: "콩이", allergyStatus: "unknown" }, "food"), /알레르기 정보를 등록하면/);
  assert.equal(emptyHomeText({ name: "콩이", allergyStatus: "has" }, "food"), "콩이에게 맞는 사료를 찾지 못했어요");
  assert.equal(emptyHomeText(null, "clothes"), "아이에게 맞는 옷을 찾지 못했어요");
});

test("짧은 이름에서는 앞의 광고 말과 브랜드만 뺀다", () => {
  assert.equal(shortName("도그웨그 트위드\n하네스 조끼", "도그웨그"), "트위드 하네스 조끼");
  assert.equal(shortName("[펫페어특가] [무료배송] 도그아이 후리스 S-2XL", "도그아이"), "후리스 S-2XL");
  assert.equal(shortName("방한 패딩 B", "도그아이"), "방한 패딩 B");
  assert.equal(shortName("도그아이", "도그아이"), "도그아이");
  assert.equal(shortName("[무료배송]", "도그아이"), "[무료배송]");
});
