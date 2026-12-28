// 실행: node --test src/features/my-page/reviews.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { answerLabels, toMyReviews, visibleState, withoutReview } from "./reviews.ts";

const purchase = { id: "a", productId: "p", name: "패딩", option: "M", purchasedOn: "2026-12-01", reviewId: "r", questions: ["size", "comfort"] };
const saved = { id: "r", productId: "p", orderItemId: "a", writtenOn: "2026-12-24", answers: { comfort: "awkward", size: "just_right" }, text: "" };

test("답 코드를 화면 문구로 바꾸고 모르는 답은 뺀다", () => {
  assert.deepEqual(answerLabels(saved.answers), ["딱 맞았어요", "조금 어색해했어요"]);
  assert.deepEqual(answerLabels({ size: "fit", kibble_size: "small" }), []);
});

test("후기에 구매한 상품 이름과 옵션을 붙인다", () => {
  const review = { id: "r", productId: "p", writtenOn: "2026-12-24", text: "", answers: ["딱 맞았어요", "조금 어색해했어요"] };
  assert.deepEqual(toMyReviews([saved], [purchase]), [{ ...review, name: "패딩", option: "M" }]);
  assert.deepEqual(toMyReviews([saved], []), [{ ...review, name: "", option: "" }]);
});

test("후기를 쓴 상품은 쓸 수 있는 목록에서 빠진다", () => {
  const other = { ...purchase, id: "b", reviewId: null };
  assert.deepEqual(withoutReview([purchase, other]), [other]);
});

test("로그아웃하면 읽어 둔 구매와 후기를 바로 가리고, 다른 계정의 것도 보여 주지 않는다", () => {
  const ready = { status: "ready", purchases: [purchase], reviews: [saved] };
  const loaded = { userId: "me", state: ready };

  // 정상 로그인 상태로 새로고침: 로그인 확인 중에는 기다리고, 읽은 뒤에는 내 기록을 보여 준다.
  assert.deepEqual(visibleState(null, false, null), { status: "loading" });
  assert.deepEqual(visibleState("me", false, null), { status: "loading" });
  assert.equal(visibleState("me", false, loaded), ready);

  // 로그아웃 응답이 늦어 쿠키가 남아 있어도 읽어 둔 것을 쓰지 않는다.
  assert.deepEqual(visibleState(null, true, loaded), { status: "login" });
  assert.deepEqual(visibleState(null, false, loaded), { status: "loading" });
  assert.deepEqual(visibleState("other", false, loaded), { status: "loading" });
});
