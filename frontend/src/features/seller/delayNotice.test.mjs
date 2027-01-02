// 실행: node --test src/features/seller/delayNotice.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 확장자 없는 "./reservations"를 못 찾아서 .ts를 붙여 준다.
registerHooks({ resolve: (name, context, next) => next(name === "./reservations" ? `${name}.ts` : name, context) });
const { delayMessage, shipDateRange } = await import("./delayNotice.ts");

test("보내지 않은 상품만 알림에 적는다", () => {
  const items = [{ name: "간식", status: "shipping" }, { name: "누빔 조끼", status: "preparing" }, { name: "신발", status: "new" }];
  assert.equal(
    delayMessage({ items }, "restock", "2027-01-08"),
    "상품 입고가 미뤄져 '누빔 조끼 외 1건' 발송이 늦어지고 있어요. 1월 8일에 보낼 예정이에요. 기다리게 해서 죄송해요.",
  );
});

test("발송 예정일은 한국 날짜로 오늘부터 90일 뒤까지 고른다", () => {
  assert.deepEqual(shipDateRange(Date.parse("2027-01-02T23:30:00+09:00")), { min: "2027-01-02", max: "2027-04-02" });
  assert.equal(shipDateRange(Date.parse("2027-01-03T00:30:00+09:00")).min, "2027-01-03");
});
