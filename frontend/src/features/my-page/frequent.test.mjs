// 실행: node --test src/features/my-page/frequent.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { frequentPurchases, readFrequent, currentPurchase } = await import("./frequent.ts");

const info = { name: "주문 상품", optionId: "opt", imageUrl: "/new.png" };
const order = (createdAt, ...items) => ({ createdAt, items: items.map(([productId, option]) => ({ ...info, productId, option })) });

test("두 번 이상 주문한 상품만 많이 산 순서로 나오고, 옵션은 마지막에 산 것이다", () => {
  const result = frequentPurchases([
    order("2026-12-01T03:00:00Z", ["a", "S"], ["b", "20g"]),
    order("2026-12-20T03:00:00Z", ["a", "M"], ["c", "45g"]),
    order("2026-12-10T03:00:00Z", ["b", "20g"]),
    order("2026-12-05T03:00:00Z", ["b", "20g"]),
  ]);
  assert.deepEqual(result, [
    { ...info, productId: "b", option: "20g", times: 3, lastOn: "2026-12-10" },
    { ...info, productId: "a", option: "M", times: 2, lastOn: "2026-12-20" },
  ]);
});

test("한 주문에서 옵션을 나눠 사도 한 번으로 센다", () => {
  assert.deepEqual(frequentPurchases([order("2026-12-01T03:00:00Z", ["a", "S"], ["a", "M"])]), []);
});

test("페이지 경계를 넘어 다른 주문만 세고 최근 서버 상품 정보를 보존한다", async () => {
  const latest = { ...order("2026-12-20T03:00:00Z", ["new", "L"]), orderId: "last" };
  const older = { ...order("2026-12-01T03:00:00Z", ["new", "S"]), orderId: "old" };
  const result = await readFrequent(async before => {
    if (!before) return { orders: [latest], hasMore: true };
    assert.equal(before, "last");
    return { orders: [latest, older], hasMore: false };
  }, new AbortController().signal);
  assert.deepEqual(result, [{ ...info, productId: "new", option: "L", times: 2, lastOn: "2026-12-20" }]);
});

const option = { optionId: "opt", stock: 2, extraPrice: 500, name: "대용량" };
const product = { price: 3000, name: "새 이름", imageUrl: "/current.png", options: [option], isSoldOut: false };

test("서버의 현재 상품명, 사진, 같은 옵션 ID의 변경된 이름과 추가금을 반영한다", () => {
  const item = currentPurchase(info, product);
  assert.equal(item.status, "available");
  assert.equal(item.name, product.name);
  assert.equal(item.imageUrl, product.imageUrl);
  assert.equal(item.option, option.name);
  assert.equal(item.price, "3,500원");
});

test("판매자 품절, 재고 소진, 옵션 삭제 및 중복 이름은 바로 담지 않는다", () => {
  const other = { ...option, optionId: "other" };
  const status = changes => currentPurchase(info, { ...product, ...changes }).status;
  assert.equal(status({ isSoldOut: true }), "soldOut");
  assert.equal(status({ options: [{ ...option, stock: 0 }] }), "soldOut");
  assert.equal(status({ options: [other] }), "choose");
  assert.equal(status({ options: [option, other] }), "choose");
  assert.equal(status({ options: [{ ...option, stock: 0 }, { ...other, name: "S" }] }), "choose");
});
