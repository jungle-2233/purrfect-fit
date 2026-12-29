import test from "node:test";
import assert from "node:assert/strict";
import { acceptSearch, readBudget, readChest, consent } from "./basket.ts";

test("선택 후 늦은 응답과 초기화 전 요청은 무시한다", () => {
  assert.equal(acceptSearch(1, 1, "manual"), false);
  assert.equal(acceptSearch(1, 2, null), false);
  assert.equal(acceptSearch(2, 2, null), true);
});
test("지역·가격·치수가 달라도 해석하고 모호한 동의는 거절한다", () => {
  assert.equal(readBudget("제주도 준비 7만 5천 원"), 75000);
  assert.equal(readBudget("총 32,000원"), 32000);
  assert.equal(readChest("오늘 미용했어"), null);
  assert.equal(readChest("지금은 37.5cm야"), 37.5);
  assert.equal(consent("응, 그렇게 주문할게."), true);
  assert.equal(consent("응, 근데 바꾸지 마"), false);
});
