import assert from "node:assert/strict";
import test from "node:test";
import { cartReturnPath } from "./cartReturnPath.ts";

test("쇼핑몰 메인에서 연 장바구니를 닫으면 쇼핑몰 메인으로 돌아간다", () => {
  assert.equal(cartReturnPath("/shop", []), "/shop");
  assert.equal(cartReturnPath("https://evil.test", []), "/");
});
