import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const fixtures = {
  userId: "first",
  authListeners: new Set(),
  ordersRead: 0,
  productReads: [],
  productGates: new Map(),
};
globalThis.frequentTest = fixtures;
const stub = (source) => "data:text/javascript," + encodeURIComponent(source);
const session = stub(`
  export const getAuthSnapshot = () => ({ session: globalThis.frequentTest.userId
    ? { userId: globalThis.frequentTest.userId } : null });
  export const subscribeAuth = listener => globalThis.frequentTest.authListeners.add(listener);
`);
const orders = stub(`
  export async function fetchMyOrders() {
    const fixture = globalThis.frequentTest;
    fixture.ordersRead++;
    const productId = fixture.userId;
    const item = { productId, optionId:"option", name:productId, option:"단일 상품", imageUrl:"" };
    return { hasMore:false, orders:[{orderId:"1",createdAt:"2026-12-24",items:[item]},
      {orderId:"2",createdAt:"2026-12-25",items:[item]}] };
  }
`);
const products = stub(`
  export async function getProduct(productId) {
    const fixture = globalThis.frequentTest;
    fixture.productReads.push(productId);
    await fixture.productGates.get(productId);
    return { name:productId, brand:"브랜드", imageUrl:"", price:1000, isSoldOut:productId==="first",
      options:[{optionId:"option",name:"단일 상품",stock:1,extraPrice:0}] };
  }
`);
const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name === "@/entities/session/sessionStore") return next(session, context);
    if (name === "@/entities/product/api") return next(products, context);
    if (name === "./api" && context.parentURL?.endsWith("/frequentPurchaseCache.ts")) return next(orders, context);
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});

const { getFrequentPurchases, loadFrequentPurchases, subscribeFrequentPurchases } =
  await import("./frequentPurchaseCache.ts");
const { notifyOrderHistoryChange } = await import("../../entities/order/orderHistoryChange.ts");

function changeAccount(userId) {
  fixtures.userId = userId;
  fixtures.authListeners.forEach(listener => listener());
}

function flush() {
  return new Promise(resolve => setImmediate(resolve));
}

test("같은 계정에서 조회를 공유하고 주문이나 계정이 바뀌면 이전 결과를 폐기한다", async (t) => {
  const storage = new Map();
  globalThis.window = new EventTarget();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  t.after(() => { delete globalThis.window; delete globalThis.localStorage; });

  const unsubscribe = subscribeFrequentPurchases(() => {});
  loadFrequentPurchases("first");
  loadFrequentPurchases("first");
  await flush();
  assert.equal(fixtures.ordersRead, 1);
  assert.equal(getFrequentPurchases().state.items[0].status, "soldOut");
  unsubscribe();

  loadFrequentPurchases("first");
  assert.equal(fixtures.ordersRead, 1);
  notifyOrderHistoryChange("second", "irrelevant");
  assert.equal(getFrequentPurchases().userId, "first");
  notifyOrderHistoryChange("first", "new-order");
  assert.equal(getFrequentPurchases(), null);

  let resolveOld;
  fixtures.productGates.set("first", new Promise(resolve => { resolveOld = resolve; }));
  loadFrequentPurchases("first");
  await flush();
  assert.equal(fixtures.ordersRead, 2);
  assert.deepEqual(fixtures.productReads, ["first", "first"]);
  changeAccount("second");
  assert.equal(getFrequentPurchases(), null);
  loadFrequentPurchases("second");
  await flush();
  assert.equal(getFrequentPurchases().state.items[0].productId, "second");
  resolveOld();
  await flush();
  assert.equal(getFrequentPurchases().state.items[0].productId, "second");

  changeAccount(null);
  changeAccount("first");
  assert.equal(getFrequentPurchases(), null);
  loadFrequentPurchases("first");
  await flush();
  assert.equal(fixtures.ordersRead, 4);
  assert.equal(getFrequentPurchases().state.items[0].productId, "first");
});
