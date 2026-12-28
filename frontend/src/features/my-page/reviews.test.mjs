// 실행: node --test src/features/my-page/reviews.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { answerLabels } = await import("../../entities/review/answers.ts");
const { isDelivered, photoChanges, toMyReviews, visibleState, withoutReview } = await import("./reviews.ts");

const purchase = { id: "a", productId: "p", name: "패딩", option: "M", purchasedOn: "2026-12-01", status: "delivered", reviewId: "r", questions: ["size", "comfort"] };
const saved = { id: "r", productId: "p", orderItemId: "a", writtenOn: "2026-12-24", answers: { comfort: "awkward", size: "just_right" }, rating: 4, text: "", imageUrls: [], imageIds: [] };

test("답 코드를 화면 문구로 바꾸고 모르는 답은 뺀다", () => {
  assert.deepEqual(answerLabels(saved.answers), ["딱 맞았어요", "조금 어색해했어요"]);
  assert.deepEqual(answerLabels({ appetite: "well", after_eating: "fine", kibble_size: "just_right" }), ["잘 먹었어요", "괜찮았어요", "적당했어요"]);
  assert.deepEqual(answerLabels({ size: "fit", smell: "good" }), []);
});

test("후기에 구매한 상품 이름과 옵션, 고칠 때 물을 질문을 붙인다", () => {
  const review = { id: "r", productId: "p", writtenOn: "2026-12-24", rating: 4, text: "", imageUrls: [], imageIds: [], answers: ["딱 맞았어요", "조금 어색해했어요"], answerCodes: saved.answers };
  assert.deepEqual(toMyReviews([saved], [purchase]), [{ ...review, name: "패딩", option: "M", questions: ["size", "comfort"] }]);
  // 구매를 못 찾으면 저장된 답의 질문을 다시 묻는다.
  assert.deepEqual(toMyReviews([saved], []), [{ ...review, name: "", option: "", questions: ["comfort", "size"] }]);
});

test("후기를 쓴 상품은 쓸 수 있는 목록에서 빠진다", () => {
  const other = { ...purchase, id: "b", reviewId: null };
  assert.deepEqual(withoutReview([purchase, other]), [other]);

  // 배송 전 상품도 목록에는 보이지만 뒤로 가고, 후기는 배송이 끝난 것만 쓸 수 있다.
  const shipping = { ...other, id: "c", status: "shipping" };
  assert.deepEqual(withoutReview([shipping, purchase, other]), [other, shipping]);
  assert.deepEqual([other, shipping, { status: "new" }].map(isDelivered), [true, false, false]);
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

test("고치기 창에서 뺀 사진의 번호와 새로 고른 사진을 고른다", () => {
  const saved = { imageUrls: ["/a.jpg", "/b.jpg", "/c.jpg"], imageIds: ["A", "B", "C"] };
  assert.deepEqual(photoChanges(saved, saved.imageUrls), { removed: [], added: [] });
  assert.deepEqual(photoChanges(saved, ["/a.jpg", "data:new", "/c.jpg"]), { removed: ["B"], added: ["data:new"] });
  assert.deepEqual(photoChanges(saved, []), { removed: ["A", "B", "C"], added: [] });
});

