import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({
  resolve(name, context, next) {
    return next(name === "@/entities/cart/cart" ? "./cart.ts" : name, context);
  },
});
const {
  cancelGuestMerge, clearGuestCheckout, guestCheckoutLines, mergeGuestCart, rememberGuestCheckout, restoreGuestCheckout,
  withCartLock,
} = await import("./guestCart.ts");
import * as cart from "./cart.ts";
import { readLines, summarize, updateCart } from "./cart.ts";

test("교체 적용 기록은 저장된 승인만 읽고 없거나 읽기 실패한 기록은 구분한다", () => {
  assert.deepEqual(cart.readApprovalIds(JSON.stringify({ lines: [], approvalIds: ["applied"] })), ["applied"]);
  assert.deepEqual(cart.readApprovalIds("[]"), []);
  assert.deepEqual(cart.readApprovalIds(null), []);
  assert.equal(cart.readApprovalIds(undefined), null);
  assert.equal(cart.readApprovalIds("{"), null);
});
const prefix = "pawfit-cart-v2:";
const guest = prefix + "guest";
const member = prefix + "a";
const other = prefix + "b";
const journal = prefix + "merge";
const small = { productId: "p", optionId: "s", option: "S", quantity: 2 };
const large = { ...small, optionId: "l", option: "L", quantity: 1 };
const existing = { ...small, quantity: 3, selected: false };
const product = {
  productId: "p", choices: ["S", "L"], unitPrice: 10000,
  options: [
    { optionId: "s", name: "S", stock: 10, extraPrice: 0 },
    { optionId: "l", name: "L", stock: 10, extraPrice: 1000 },
  ],
};

function setup(incoming, saved) {
  const data = new Map([[other, JSON.stringify([large])]]);
  if (incoming) data.set(guest, JSON.stringify(incoming));
  if (saved) data.set(member, JSON.stringify(saved));
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const queues = new Map();
  const locks = {
    request(key, fn) {
      const next = (queues.get(key) ?? Promise.resolve()).then(fn);
      queues.set(key, next.catch(() => {}));
      return next;
    },
  };
  const session = new Map();
  const tab = {
    getItem: key => session.get(key) ?? null,
    setItem: (key, value) => session.set(key, value),
    removeItem: key => session.delete(key),
  };
  return { data, storage, locks, tab, run: (user = "a") => mergeGuestCart(user, { storage, tab, locks }) };
}

test("교체와 승인 기록은 한 번에 쓰고 재담기와 로그인 병합 후에도 재사용을 차단한다", async () => {
  const { storage, run, data } = setup([small], [large]);
  const sold = { ...product, options: [product.options[0], { ...product.options[1], stock: 0 }] };
  const action = { type: "replaceSoldOut", line: large, replacement: { ...small, quantity: 1 },
    unitPrice: 10000, approvalId: "approval" };
  const save = storage.setItem;
  storage.setItem = () => { throw new Error("quota"); };
  assert.throws(() => cart.saveCartAction(storage, member, action, [sold]), /quota/);
  assert.equal(data.get(member), JSON.stringify([large]));
  let writes = 0;
  storage.setItem = (...args) => { writes++; save(...args); };
  cart.saveCartAction(storage, member, action, [sold]);
  assert.equal(writes, 1);
  assert.deepEqual(readLines(data.get(member)), [action.replacement]);
  assert.equal((await run()).status, "merged");
  const lines = readLines(data.get(member));
  const order = cart.verifyOrder(lines, summarize(lines, [product]), [product]);
  cart.checkoutCart(member, lines, order, () => ({ order, rollback: assert.fail }), storage);
  assert.deepEqual(readLines(data.get(member)), []);
  cart.saveCartAction(storage, member, { type: "add", ...large }, [product]);
  const before = data.get(member);
  assert.throws(() => cart.saveCartAction(storage, member, action, [sold]), /이미 처리/);
  assert.equal(data.get(member), before);
  cart.saveCartAction(storage, member, { ...action, approvalId: "second" }, [sold]);
  assert.deepEqual(readLines(data.get(member)), [action.replacement]);
});

test("같은 장바구니 승인 두 건은 순차 실행한다", async () => {
  const { locks } = setup();
  const order = [];
  await Promise.all([1, 2].map(id => withCartLock(async () => {
    order.push(id);
    await Promise.resolve();
    order.push(id);
  }, locks)));
  assert.deepEqual(order, [1, 1, 2, 2]);
});

test("비회원 기록이 없거나 비었으면 회원 기록을 쓰거나 완료 안내를 반복하지 않는다", async () => {
  for (const incoming of [undefined, []]) {
    const { run, data } = setup(incoming, [existing]);
    const before = new Map(data);
    assert.equal((await run()).status, "empty");
    assert.deepEqual(data, before);
  }
});

test("회원 장바구니가 비면 선택 여부와 함께 옮기고 다른 계정은 유지한다", async () => {
  const incoming = [small, { ...large, selected: false }];
  const { run, data } = setup(incoming);
  assert.deepEqual(await run(), { status: "merged", lines: incoming });
  assert.deepEqual(readLines(data.get(member)), incoming);
  assert.equal(data.has(guest), false);
  assert.equal(data.has(journal), false);
  assert.equal(data.get(other), JSON.stringify([large]));
  assert.equal((await run()).status, "empty");
});

test("회원 3개와 비회원 2개를 합쳐도 로그인 직전 주문은 2개이고 회원 선택 상태는 유지한다", async () => {
  const incoming = [small, { ...large, selected: false }];
  const checkout = guestCheckoutLines(incoming);
  const { run, data } = setup(incoming, [existing]);
  await run();
  const lines = readLines(data.get(member));
  assert.deepEqual(lines, [{ ...existing, quantity: 5 }, incoming[1]]);
  assert.deepEqual(checkout, [small]);
  assert.equal(summarize(checkout, [product]).total, 23000);
  assert.equal(summarize(lines, [product]).total, 61000);
  assert.equal(summarize(lines, [product]).shipping, 0);
});

test("회원의 선택 상품과 비회원 미선택 상품은 주문서에 자동 추가하지 않는다", async () => {
  const incoming = [{ ...small, selected: false }];
  const { run } = setup(incoming, [small, large]);
  assert.deepEqual((await run()).lines, [{ ...small, quantity: 4 }, large]);
  assert.deepEqual(guestCheckoutLines(incoming), []);
});

test("같은 탭의 로그인·온보딩 복귀는 병합한 본인의 선택 수량만 복원한다", async () => {
  const { run, tab } = setup([small], [existing, large]);
  const id = rememberGuestCheckout([small], tab);
  assert.equal(restoreGuestCheckout(id, "a", [existing], tab), null);
  const { lines } = await run();
  assert.deepEqual(restoreGuestCheckout(id, "a", lines, tab), [small]);
  assert.equal(restoreGuestCheckout(id, "b", lines, tab), null);
  assert.equal(restoreGuestCheckout(id, "a", [large], tab), null);
  assert.equal(restoreGuestCheckout(id, "a", lines, setup().tab), null);
  clearGuestCheckout("old", tab);
  assert.deepEqual(restoreGuestCheckout(id, "a", lines, tab), [small]);
  clearGuestCheckout(id, tab);
  assert.equal(restoreGuestCheckout(id, "a", lines, tab), null);
});

test("로그인 중 비회원 선택이 바뀌면 예전 주문으로 복귀하지 않는다", async () => {
  const { run, tab } = setup([large], [existing]);
  const id = rememberGuestCheckout([small], tab);
  const { lines } = await run();
  assert.equal(restoreGuestCheckout(id, "a", lines, tab), null);
});

test("재시도 전에 회원 장바구니가 변경되면 덮어쓰거나 중복 합산하지 않는다", async () => {
  const { run, storage, data } = setup([small], [existing]);
  const remove = storage.removeItem;
  storage.removeItem = () => { throw new Error("interrupted"); };
  await run();
  storage.removeItem = remove;
  data.set(member, JSON.stringify([large]));
  const before = new Map(data);
  assert.equal((await run()).status, "failed");
  assert.deepEqual(data, before);
});

test("재고 초과·품절·판매 중지로 결제가 불가능해도 병합 수량은 보존한다", async () => {
  const { run } = setup([small], [existing]);
  const { lines } = await run();
  assert.equal(lines[0].quantity, 5);
  assert.equal(summarize(lines, []).rows.length, 0);
  assert.equal(summarize(lines, [{ ...product, soldOut: true }]).rows.length, 0);
  const low = { ...product, options: [{ ...product.options[0], stock: 4 }] };
  assert.equal(summarize(lines, [low]).rows.length, 0);
});

test("여러 탭의 세션 복원과 동시 로그인에도 한 번만 합산하고 안내한다", async () => {
  const { run, data } = setup([small], [existing]);
  const results = await Promise.all([run(), run(), run("b")]);
  assert.deepEqual(results.map(result => result.status), ["merged", "empty", "empty"]);
  assert.equal(readLines(data.get(member))[0].quantity, 5);
  assert.equal(data.get(other), JSON.stringify([large]));
});

for (const [operation, key, after] of [
  ["setItem", journal, false], ["setItem", member, false], ["setItem", member, true],
  ["removeItem", guest, false], ["removeItem", journal, false],
]) {
  test(`${operation} ${key} ${after ? "직후" : "직전"} 중단 시 재시도해도 유실·중복이 없다`, async () => {
    const { run, data, storage } = setup([small], [existing]);
    const original = storage[operation];
    storage[operation] = (...args) => {
      if (args[0] !== key) return original(...args);
      if (after) original(...args);
      throw new Error("storage failure");
    };
    assert.equal((await run()).status, "failed");
    assert.ok(data.has(guest) || readLines(data.get(member))[0].quantity === 5);
    storage[operation] = original;
    assert.equal((await run()).status, "merged");
    assert.equal((await run()).status, "empty");
    assert.equal(readLines(data.get(member))[0].quantity, 5);
    assert.equal(data.has(guest), false);
  });
}

test("회원 저장 후 중단된 병합은 다른 계정에서 이어받지 않는다", async () => {
  const { run, data, storage } = setup([small], [existing]);
  const remove = storage.removeItem;
  storage.removeItem = () => { throw new Error("interrupted"); };
  await run();
  storage.removeItem = remove;
  assert.equal((await run("b")).status, "failed");
  assert.equal(data.get(other), JSON.stringify([large]));
  assert.equal((await run()).status, "merged");
});

test("유효하지 않은 옵션이나 수량 합산 오버플로가 있으면 양쪽을 보존한다", async () => {
  for (const line of [{ ...small, optionId: "" }, { ...small, quantity: Number.MAX_SAFE_INTEGER }]) {
    const { run, data } = setup([line], [existing]);
    const before = new Map(data);
    assert.equal((await run()).status, "failed");
    assert.deepEqual(data, before);
  }
});

test("미선택 회원 상품 3개에 합친 2개만 주문 후 차감하고 기존 선택을 보존한다", async () => {
  const { run, tab } = setup([small], [existing, large]);
  const id = rememberGuestCheckout([small], tab);
  const { lines } = await run();
  const guestSelection = restoreGuestCheckout(id, "a", lines, tab);
  const action = { type: "purchased", expected: lines, items: [small], guestSelection };
  assert.deepEqual(updateCart(lines, action, []), [existing, large]);
  assert.throws(() => updateCart(lines, { ...action, items: [existing] }, []));
  assert.throws(() => updateCart(lines, { ...action, items: [large] }, []));
  assert.throws(() => updateCart(lines, { ...action, guestSelection: undefined }, []));
});

test("잠금 대기 중 계정이 바뀌면 이전 세션이 장바구니를 가져가지 않는다", async () => {
  const { storage, tab, data } = setup([small], [existing]);
  const before = new Map(data);
  const locks = { request: (_key, fn) => fn() };
  await mergeGuestCart("a", { storage, tab, locks }, () => false);
  assert.deepEqual(data, before);
});

for (const written of [false, true]) {
  test(`회원 저장 ${written ? "직후" : "직전"} 실패하고 다른 탭에서 비회원 수량이 바뀌어도 한 번만 합친다`, async () => {
    const { run, data, storage, tab } = setup([small], [existing]);
    const id = rememberGuestCheckout([small], tab);
    const save = storage.setItem;
    storage.setItem = (key, value) => {
      if (key !== member) return save(key, value);
      if (written) save(key, value);
      throw new Error("quota");
    };
    assert.equal((await run()).status, "failed");
    save(guest, JSON.stringify([{ ...small, quantity: 1 }, large]));
    const snapshot = new Map(data);
    assert.equal((await run("b")).status, "failed");
    assert.deepEqual(data, snapshot);

    // 재계산한 기록을 쓴 뒤 회원 저장이 한 번 더 중단돼도 복구한다.
    storage.setItem = (key, value) => {
      if (key === member) throw new Error("quota");
      save(key, value);
    };
    assert.equal((await run()).status, "failed");
    storage.setItem = save;
    const result = await run();
    assert.deepEqual(result, { status: "merged", lines: [{ ...existing, quantity: 4 }, large] });
    assert.equal(restoreGuestCheckout(id, "a", result.lines, tab), null);
    assert.equal(data.has(guest), false);
    assert.equal(data.has(journal), false);
    assert.equal((await run()).status, "empty");
    assert.equal((await run("b")).status, "empty");
    assert.equal(data.get(other), JSON.stringify([large]));
  });
}

test("회원 저장 전 중단된 뒤 비회원 장바구니가 삭제되면 기록만 정리한다", async () => {
  const { run, data } = setup(null, [existing]);
  data.set(journal, JSON.stringify({ userId: "a", before: data.get(member), guest: JSON.stringify([small]) }));
  assert.equal((await run()).status, "empty");
  assert.equal(data.get(member), JSON.stringify([existing]));
  assert.equal(data.has(journal), false);
});

test("주문 선택을 계정에 연결한 뒤 정리가 중단되면 변경 전 주문서를 다시 사용하지 않는다", async () => {
  const { run, data, storage, tab } = setup([small], [existing]);
  const id = rememberGuestCheckout([small], tab);
  const remove = storage.removeItem;
  storage.removeItem = () => { throw new Error("interrupted"); };
  assert.equal((await run()).status, "failed");
  storage.removeItem = remove;
  data.set(guest, JSON.stringify([large]));
  const { lines } = await run();
  assert.deepEqual(lines, [existing, large]);
  assert.equal(restoreGuestCheckout(id, "a", lines, tab), null);
});

test("비회원 옵션 중복으로 실패하면 양쪽 원본을 유지하고 이번 탭 주문만 취소한다", async () => {
  const { data, run, storage, tab } = setup([small, small], [existing]);
  rememberGuestCheckout([small], tab);
  const before = new Map(data);
  assert.equal((await run()).status, "failed");
  assert.equal(cancelGuestMerge("a", storage, tab), true);
  assert.equal(tab.getItem(prefix + "guest-checkout"), null);
  assert.deepEqual(data, before);
});

test("중단 기록 또는 손상된 회원 데이터가 있으면 취소로 우회하지 않는다", () => {
  const { data, storage, tab } = setup([small], [existing]);
  rememberGuestCheckout([small], tab);
  data.set(journal, JSON.stringify({ userId: "a" }));
  assert.equal(cancelGuestMerge("a", storage, tab), false);
  assert.ok(data.has(journal));
  data.delete(journal);
  data.set(member, "{");
  assert.equal(cancelGuestMerge("a", storage, tab), false);
  assert.ok(tab.getItem(prefix + "guest-checkout"));
});
