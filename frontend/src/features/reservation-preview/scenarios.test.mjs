import assert from "node:assert/strict";
import test from "node:test";
import { examples, fresh, updateBooking, action, destination, schedule } from "./scenarios.ts";

for (const kind of ["grooming", "hotel"]) {
  const rows = examples.filter(row => row.kind === kind);
  test(kind + " 알림은 확정, 거절, 업체 취소, 만료만 제공하고 서로 다른 예약을 연다", () => {
    const notices = rows.filter(row => row.ago);
    assert.deepEqual(notices.map(row => row.stage).sort(), ["confirmed", "expired", "rejected", "seller"]);
    assert.equal(new Set(notices.map(row => destination(false,kind,row.id))).size, 4);
    for (const row of notices) {
      assert.ok(schedule(row).includes(kind === "hotel" ? "2박" : "16:00"));
      if (row.stage !== "confirmed") assert.ok(row.reason);
    }
  });
  test(kind + " 완료한 예약만 후기 작성 또는 조회가 가능하다", () => {
    assert.equal(action("completed", false), "후기 작성");
    assert.equal(action("completed", true), "내 후기 보기");
    for (const state of ["rejected", "seller", "expired", "user", "withdrawn", "no_show"]) {
      assert.equal(action(state, false), null);
      assert.equal(action(state, true), null);
    }
  });
  test(kind + " 신청 철회와 예약 취소는 원본 알림이나 다른 예약을 바꾸지 않는다", () => {
    for (const row of rows) {
      const changes = { read: [row.id], canceled: [row.id] };
      const next = updateBooking(row, changes);
      if (row.stage === "pending") {
        assert.equal(next.stage, "withdrawn");
        assert.equal(next.deadline, undefined);
      } else if (row.stage === "confirmed") assert.equal(next.stage, "user");
      else assert.equal(next, row);
      assert.equal(updateBooking(row, fresh), row);
      for (const other of examples.filter(item => item !== row)) assert.equal(updateBooking(other, changes), other);
    }
  });
}
