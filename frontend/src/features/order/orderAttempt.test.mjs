import test from "node:test";
import assert from "node:assert/strict";
import { beginAttempt, lookupPending, readAttempt, restoreCheckout } from "./orderAttempt.ts";

const checkout = {
  delivery: { recipient: "김콩이", phone: "01012345678", postalCode: "12345", address: "서울로 1", detail: "" },
  payment: "간편결제", request: "문 앞",
};
const line = { productId: "vest", optionId: "small", quantity: 1 };
const other = { ...line, optionId: "medium" };

function setup() {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  return { data, storage, start: (lines = [line], form = checkout, key = "user") =>
    beginAttempt(key, form, lines, null, storage) };
}

test("재시도는 순서와 중복 행에 관계없이 같은 키를 쓰고 완료 후에는 새 키를 쓴다", async () => {
  const { start, data } = setup();
  const first = await start([line, other, line]);
  const retry = await start([other, { ...line, quantity: 2 }]);
  assert.equal(first.idempotencyKey, retry.idempotencyKey);
  assert.doesNotMatch([...data.values()].join(), /김콩이|01012345678|서울로/);
  retry.finish();
  assert.equal(data.size, 0);
  assert.notEqual((await start([line, other, line])).idempotencyKey, first.idempotencyKey);
});

for (const originalFirst of [true, false]) {
  test(`복구 조회가 저장보다 앞서도 ${originalFirst ? "원본" : "수정본"} 하나만 저장된다`, async () => {
    const { start, storage } = setup();
    const orders = new Map();
    const lookup = async key => orders.get(key) ?? null;
    // 서버가 잠금을 얻은 순서대로 같은 키의 첫 주문만 확정한다.
    function commit(attempt, receipt) {
      if (orders.has(attempt.idempotencyKey)) return 409;
      orders.set(attempt.idempotencyKey, receipt);
      return 201;
    }
    const first = await start();
    const original = { checkout, items: [line] };
    const changed = { checkout: { ...checkout, delivery: { ...checkout.delivery, address: "새 주소" } },
      items: [{ ...line, quantity: 2 }] };
    assert.equal((await lookupPending("user", lookup, storage)).saved, null);
    const retry = await beginAttempt("user", changed.checkout, changed.items, changed.items, storage);
    const requests = [[first, original], [retry, changed]];
    if (!originalFirst) requests.reverse();
    assert.deepEqual(requests.map(args => commit(...args)), [201, 409]);
    first.finish();
    const result = await lookupPending("user", lookup, storage);
    assert.deepEqual(result.saved, originalFirst ? original : changed);
    assert.equal(result.mismatch, originalFirst);
    assert.equal(orders.size, 1);
    assert.notEqual((await start([line], checkout, "another")).idempotencyKey, first.idempotencyKey);
  });
}

test("배송지만 수정한 재시도도 최초 주문이 저장됐으면 다른 내용임을 알린다", async () => {
  const { start, storage } = setup();
  const first = await start();
  const retry = await start([line], { ...checkout, delivery: { ...checkout.delivery, address: "새 주소" } });
  assert.equal(retry.idempotencyKey, first.idempotencyKey);
  const result = await lookupPending("user", async () => ({ checkout, items: [line] }), storage);
  assert.equal(result.mismatch, true);
  result.pending.finish();
  assert.notEqual((await start()).idempotencyKey, first.idempotencyKey);
});

test("새로고침 후 요청 키와 장바구니만 복구하고 완료한 시도는 지운다", async () => {
  const { storage } = setup();
  const first = await beginAttempt("user", checkout, [line], [line, other], storage);
  const pending = readAttempt("user", storage);
  assert.equal(pending.idempotencyKey, first.idempotencyKey);
  assert.deepEqual(pending.cart, [line, other]);
  assert.equal(readAttempt("another", storage), null);
  pending.finish();
  assert.equal(readAttempt("user", storage), null);
});

for (const [name, before, after] of [
  ["장바구니에서 즉시 구매", [line], null],
  ["즉시 구매에서 장바구니", null, [line]],
  ["장바구니의 다른 상품 변경", [line], [line, other]],
]) {
  test(name + " 재시도는 요청 키를 유지하고 현재 장바구니 정보로 복구한다", async () => {
    const { storage } = setup();
    const first = await beginAttempt("user", checkout, [line], before, storage);
    const retry = await beginAttempt("user", checkout, [line], after, storage);
    assert.equal(retry.idempotencyKey, first.idempotencyKey);
    assert.deepEqual(retry.cart, after);
    first.finish();
    assert.deepEqual(readAttempt("user", storage)?.cart, after);
    retry.finish();
    assert.equal(readAttempt("user", storage), null);
  });
}

test("응답 유실 후 비회원 선택 수량과 기존 회원 수량을 구분해서 복구한다", async () => {
  const { storage } = setup();
  const guest = { id: "guest-attempt", lines: [line] };
  const cart = [{ ...line, quantity: 4, selected: false }];
  const first = await beginAttempt("user", checkout, [line], cart, storage, guest);
  assert.deepEqual(readAttempt("user", storage).guestCheckout, guest);
  const direct = await beginAttempt("user", checkout, [line], null, storage);
  assert.equal(first.idempotencyKey, direct.idempotencyKey);
  assert.equal(readAttempt("user", storage).guestCheckout, undefined);
});

test("완료한 비회원 주문 새로고침은 같은 계정·선택의 영수증만 조회하고 다음 주문은 보존한다", async () => {
  const { storage, data } = setup();
  const guest = { id: "guest-a", lines: [line] };
  const done = await beginAttempt("user", checkout, [line], [line], storage, guest);
  done.finish();
  assert.doesNotMatch([...data.values()].join(), /김콩이|01012345678|서울로|vest/);
  const unexpected = async () => assert.fail("다른 주문의 영수증을 조회하면 안 된다");
  for (const [owner, id] of [["another", guest.id], ["user", "expired"], ["user", undefined]]) {
    assert.equal((await restoreCheckout(owner, id, unexpected, storage)).saved, null);
  }
  const next = await beginAttempt("user", checkout, [other], [other], storage);
  const lookup = async key => {
    assert.equal(key, done.idempotencyKey);
    return { id: "receipt" };
  };
  for (let i = 0; i < 2; i++) {
    const result = await restoreCheckout("user", guest.id, lookup, storage);
    assert.equal(result.pending, null);
    assert.equal(result.saved.id, "receipt");
    assert.equal(readAttempt("user", storage).idempotencyKey, next.idempotencyKey);
  }
});

test("완료한 주문의 영수증이 없으면 만료된 선택과 구분하고 다른 주문을 복구하지 않는다", async () => {
  const { storage } = setup();
  const guest = { id: "completed", lines: [line] };
  const done = await beginAttempt("user", checkout, [line], [line], storage, guest);
  done.finish();
  const expired = await restoreCheckout("user", "expired", async () => null, storage);
  assert.ok(!expired.missingReceipt);
  const next = await beginAttempt("user", checkout, [other], [other], storage);
  const keys = [];
  const result = await restoreCheckout("user", guest.id, async key => {
    keys.push(key);
    return null;
  }, storage);
  assert.deepEqual(keys, [done.idempotencyKey]);
  assert.equal(result.missingReceipt, true);
  assert.equal(result.pending, null);
  assert.equal(readAttempt("user", storage).idempotencyKey, next.idempotencyKey);
  await assert.rejects(restoreCheckout("user", guest.id, async () => {
    throw new Error("offline");
  }, storage), /offline/);
});
