import assert from "node:assert/strict";
import test from "node:test";
import { applyRead, elapsed, internalLink, noticeSource } from "./inbox.ts";

test("한 건만 읽고 중복 응답이나 다른 계정의 결과는 무시한다", () => {
  const a = { id: "a", readAt: null };
  const b = { id: "b", readAt: null };
  const inbox = { items: [a, b], unreadCount: 2, page: 2, hasMore: true };
  const read = { ...a, readAt: "2026-12-30T01:00:00Z" };
  const next = applyRead(inbox, read);
  assert.deepEqual(next, { items: [read, b], unreadCount: 1, page: 2, hasMore: true });
  assert.equal(applyRead(next, read), next);
  assert.equal(applyRead(next, { ...read, id: "other" }), next);
  assert.equal(applyRead(next, { ...read, id: "b" }).unreadCount, 0);
});

test("알림 유형과 경과 시간을 한글로 표시한다", () => {
  assert.equal(noticeSource("penpal_letter"), "개개팅");
  assert.equal(noticeSource("penpal_ended"), "개개팅");
  assert.equal(noticeSource("product_changed"), "상품");
  assert.equal(noticeSource("reservation_confirmed"), "예약");
  assert.equal(noticeSource("walk_joined"), "산책 모임");
  assert.equal(noticeSource("consult_answered"), "상담");
  const start = "2026-12-30T01:00:00Z";
  assert.deepEqual([0, 1, 60, 1440].map((n) => elapsed(start, Date.parse(start) + n * 60000)),
    ["방금 전", "1분 전", "1시간 전", "1일 전"]);
});

test("알림 링크는 사이트 내부 경로만 허용한다", () => {
  for (const path of [null, "//outside.example", "/\\outside.example", "javascript:alert(1)"]) {
    assert.equal(internalLink(path), null);
  }
  assert.equal(internalLink("/my-page?tab=orders"), "/my-page?tab=orders");
});
