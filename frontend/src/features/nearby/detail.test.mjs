import assert from "node:assert/strict";
import test from "node:test";
import { rateLabel, schedule, weightLabel } from "./detail.ts";

test("체중 구간 양쪽 경계와 미용 시간 및 1박 요금을 구분한다", () => {
  assert.equal(weightLabel({ overKg: null, maxKg: 5 }), "5kg 이하");
  assert.equal(weightLabel({ overKg: 5, maxKg: 10 }), "5kg 초과 · 10kg 이하");
  assert.equal(weightLabel({ overKg: 10, maxKg: null }), "10kg 초과");
  assert.equal(rateLabel({ price: 55000, durationMinutes: 90 }, false), "90분 · 55,000원");
  assert.equal(rateLabel({ price: 65000 }, true), "1박 · 65,000원");
});

test("요일 순서에 따라 휴무, 휴게시간, 자정 마감 표시", () => {
  const week = schedule([{ weekday: 6, open: "09:00", close: "24:00",
    breaks: [{ start: "13:00", end: "14:00" }] }]);
  assert.equal(week[0].time, "휴무");
  assert.deepEqual(week[6], { day: "일", time: "09:00 – 24:00", breaks: "13:00 – 14:00" });
});
