import assert from "node:assert/strict";
import test from "node:test";
import { resolveSafeReturnPath } from "./returnPath.ts";

test("돌아갈 곳이 없거나 안전하지 않으면 콩이 화면으로 간다", () => {
  for (const raw of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/login", "/signup?next=/order"]) {
    assert.equal(resolveSafeReturnPath(raw), "/pet-agent");
  }
});

test("보던 화면이 있으면 그 화면으로 돌아간다", () => {
  for (const path of ["/shop", "/order?guestCheckout=1"]) assert.equal(resolveSafeReturnPath(path), path);
});
