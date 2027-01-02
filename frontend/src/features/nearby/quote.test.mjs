import assert from "node:assert/strict";
import test from "node:test";
import { initialQuoteService, quotePath, quoteSchedule, scheduleLimits } from "./quote.ts";

test("호텔 필터로 진입하면 첫 객실을 고르고 다른 진입 경로는 첫 메뉴를 유지한다", () => {
  const grooming = { serviceId: "wash", serviceType: "grooming" };
  const hotel = { serviceId: "room", serviceType: "hotel" };
  const services = [grooming, hotel];
  assert.equal(quotePath("mixed", true), "/nearby/mixed/quote?service=hotel");
  assert.equal(quotePath("mixed"), "/nearby/mixed/quote");
  assert.equal(initialQuoteService(services, true), "room");
  assert.equal(initialQuoteService(services, false), "wash");
  assert.equal(initialQuoteService([grooming], true), "wash");
});

test("한국 날짜 기준 90일 뒤까지 미용 방문과 호텔 입실을 허용한다", (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-12-31T15:00:00Z"));
  const limits = scheduleLimits("2028-03-31");
  assert.equal(limits.today, "2028-01-01");
  assert.equal(limits.lastStart, "2028-03-31");
  assert.deepEqual(quoteSchedule("grooming", "2028-03-31", "14:00", ""), {
    startAt: "2028-03-31T14:00:00+09:00",
  });
  assert.equal(quoteSchedule("grooming", "2028-04-01", "14:00", ""), null);
  assert.equal(quoteSchedule("hotel", "2028-04-01", "", "2028-04-02"), null);
  assert.deepEqual(quoteSchedule("hotel", "2028-03-31", "", "2028-04-30"), {
    checkInDate: "2028-03-31", checkOutDate: "2028-04-30",
  });
  assert.equal(quoteSchedule("hotel", "2028-03-31", "", "2028-05-01"), null);
  assert.equal(quoteSchedule("hotel", "2028-03-31", "", "2028-03-31"), null);
});
