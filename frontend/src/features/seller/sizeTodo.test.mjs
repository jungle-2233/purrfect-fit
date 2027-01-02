// 실행: node --test src/features/seller/sizeTodo.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { needsSizeCheck } from "./sizeTodo.ts";

test("확인하거나 적을 사이즈만 할 일로 센다", () => {
  const statuses = ["needs_check", "by_hand", "reading", "saved", null];
  assert.deepEqual(statuses.filter((sizeStatus) => needsSizeCheck({ sizeStatus })), ["needs_check", "by_hand"]);
});
