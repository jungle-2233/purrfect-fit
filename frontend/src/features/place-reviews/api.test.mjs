import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { getMyReviews, getPlaceReviews, postReview, publicRow, ownRow } = await import("./api.ts");

test("실제 후기 경로, 정렬과 업종 필터, 작성 요청을 구분한다", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([new URL(url, "https://test.invalid").pathname + new URL(url, "https://test.invalid").search,
      options.method ?? "GET", options.body]);
    return Response.json({});
  });
  const { signal } = new AbortController();
  await getMyReviews("all", signal);
  await getMyReviews("hotel", signal);
  await getPlaceReviews("place", "high", 2, signal);
  await postReview("booking", 4, "  잘 쉬었어요.  ");
  assert.deepEqual(requests, [
    ["/api/me/place-reviews", "GET", undefined],
    ["/api/me/place-reviews?serviceType=hotel", "GET", undefined],
    ["/api/places/place/reviews?sort=high&page=2&pageSize=10", "GET", undefined],
    ["/api/reservations/booking/review", "POST", JSON.stringify({ rating: 4, content: "잘 쉬었어요." })],
  ]);
});

test("공개 목록은 이름과 예약 ID를 노출하지 않고 내 후기는 업체로 연결한다", () => {
  const review = { placeReviewId: "review", reservationId: "booking", placeId: "place",
    placeName: "호텔", petName: "콩이", serviceType: "hotel", serviceName: "기본 객실",
    createdAt: "2026-12-31T16:00:00Z", content: "편안해요.", rating: 5 };
  const row = publicRow(review);
  assert.equal(row.name, "익명");
  assert.equal(row.body, review.content);
  assert.equal(row.key, "review");
  assert.match(row.date, /2027/);
  assert.ok(!("reservationId" in row));
  assert.equal(ownRow(review).name, "콩이");
  assert.equal(ownRow(review).href, "/nearby/place#reviews");
});

test("중복 저장은 성공으로 바꾸지 않고 409를 전달한다", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "이미 작성한 후기입니다." }, { status: 409 }));
  await assert.rejects(postReview("booking", 5, "본문"), { status: 409 });
});
