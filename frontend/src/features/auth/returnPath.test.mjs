import assert from "node:assert/strict";
import test from "node:test";
import { afterLogin, afterSignup, authHref, initialAccountType, resolveSafeReturnPath } from "./returnPath.ts";

test("돌아갈 곳이 없거나 안전하지 않으면 콩이 화면으로 간다", () => {
  for (const raw of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/login", "/signup?next=/order"]) {
    assert.equal(resolveSafeReturnPath(raw), "/pet-agent");
  }
});

test("보던 화면이 있으면 그 화면으로 돌아간다", () => {
  for (const path of ["/shop", "/order?guestCheckout=1"]) assert.equal(resolveSafeReturnPath(path), path);
});

test("판매자는 커뮤니티에서 왔을 때만 돌아가고 그 밖에는 판매자센터로 가며, 소비자는 판매자센터로 가지 않는다", () => {
  assert.equal(afterLogin(null, "seller"), "/seller");
  assert.equal(afterLogin("/order", "seller"), "/seller");
  assert.equal(afterLogin("/sellers", "seller"), "/seller");
  assert.equal(afterLogin("/seller?consult=1", "seller"), "/seller?consult=1");
  for (const path of ["/community", "/community?tab=consult", "/community/photos/mine"]) assert.equal(afterLogin(path, "seller"), path);
  assert.equal(afterLogin("/communityx", "seller"), "/seller");
  assert.equal(afterLogin("/seller/orders", "buyer"), "/pet-agent");
  assert.equal(afterLogin("/shop", "buyer"), "/shop");
});

test("가입하면 소비자는 반려견 등록, 판매자는 가게 만들기로 간다", () => {
  assert.equal(afterSignup(null, "buyer"), "/onboarding");
  assert.equal(afterSignup("/shop", "buyer"), "/onboarding");
  assert.equal(afterSignup("/order?guestCheckout=1", "buyer"), "/onboarding?next=%2Forder%3FguestCheckout%3D1");
  assert.equal(afterSignup("/order?guestCheckout=1", "seller"), "/seller");
  assert.equal(afterSignup("/community", "seller"), "/seller");
});

test("판매자센터에서 왔으면 판매자를 먼저 고르고, 화면을 옮겨도 고른 것과 주문서가 남는다", () => {
  assert.equal(initialAccountType(null, "/seller/orders"), "seller");
  assert.equal(initialAccountType(null, "/order"), "buyer");
  assert.equal(initialAccountType("buyer", "/seller"), "buyer");
  const moved = new URL(authHref("/signup", "/order?guestCheckout=1", "seller"), "http://localhost").searchParams;
  assert.equal(initialAccountType(moved.get("type"), moved.get("next")), "seller");
  assert.equal(moved.get("next"), "/order?guestCheckout=1");
});
