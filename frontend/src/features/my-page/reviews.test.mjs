// 실행: node --test src/features/my-page/reviews.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { parseReviews, withoutReview } from "./reviews.ts";

const purchase = { id: "a", productId: "p", option: "M", purchasedOn: "2026-12-01" };
const review = { ...purchase, writtenOn: "2026-12-24", answers: ["딱 맞았어요"], text: "" };

test("저장된 후기를 읽고 깨진 것만 뺀다", () => {
  assert.deepEqual(parseReviews(JSON.stringify([review, null, { id: "b" }, { ...review, answers: [] }])), [review]);
  assert.deepEqual(parseReviews(null), []);
  assert.deepEqual(parseReviews("{깨짐"), []);
  assert.deepEqual(parseReviews('{"id":"a"}'), []);
});

test("후기를 쓴 상품은 쓸 수 있는 목록에서 빠진다", () => {
  const other = { ...purchase, id: "b" };
  assert.deepEqual(withoutReview([purchase, other], [review]), [other]);
});
