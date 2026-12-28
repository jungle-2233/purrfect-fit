import test from "node:test";
import assert from "node:assert/strict";
import { beginAttempt, readAttempt } from "./orderAttempt.ts";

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

test("주문 내용이나 계정이 바뀌면 새 키를 쓰며 이전 완료 처리가 다음 요청을 지우지 않는다", async () => {
  const { start } = setup();
  const first = await start();
  const second = await start([other]);
  first.finish();
  assert.equal((await start([other])).idempotencyKey, second.idempotencyKey);
  const attempts = [first, second, await start([other], { ...checkout, request: "경비실" }),
    await start([other], { ...checkout, request: "경비실" }, "another")];
  assert.equal(new Set(attempts.map(a => a.idempotencyKey)).size, 4);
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
