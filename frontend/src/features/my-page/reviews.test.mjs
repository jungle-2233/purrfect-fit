// 실행: node --test src/features/my-page/reviews.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { answerLabels, toMyReviews, withoutReview } from "./reviews.ts";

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
