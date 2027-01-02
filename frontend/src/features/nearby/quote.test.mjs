import assert from "node:assert/strict";
import test from "node:test";
import { initialQuoteFields, initialQuoteService, quotePath, quoteSchedule, scheduleLimits } from "./quote.ts";
import { readQuotePrefill } from "../../lib/quotePrefill.ts";

test("채팅 미용 일정은 한국 시간으로 표시하고 유효한 메뉴와 반려견을 미리 고른다", (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-01T00:00:00Z"));
  const services = [{ serviceId: "wash", serviceType: "grooming" }, { serviceId: "cut", serviceType: "grooming" }];
  const pets = [{ petId: "first" }, { petId: "second" }];
  assert.deepEqual(initialQuoteFields(services, pets, false, {
    serviceId: "cut", petId: "second", startAt: "2027-01-02T18:00:00Z",
  }), { serviceId: "cut", petId: "second", date: "2027-01-03", time: "03:00", checkOut: "" });
  assert.deepEqual(initialQuoteFields(services, pets, false, {
    serviceId: "deleted", petId: "other-owner", startAt: "2026-12-30T18:00:00Z",
  }), { serviceId: "wash", petId: "first", date: "", time: "", checkOut: "" });
});

test("호텔 일정은 입실·퇴실일을 쓰고 잘못된 퇴실일은 비워 둔다", (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-01T00:00:00Z"));
  const services = [{ serviceId: "wash", serviceType: "grooming" }, { serviceId: "room", serviceType: "hotel" }];
  const pets = [{ petId: "first" }];
  const prefill = { checkInDate: "2027-01-03", checkOutDate: "2027-01-06" };
  assert.deepEqual(initialQuoteFields(services, pets, true, prefill),
    { serviceId: "room", petId: "first", date: "2027-01-03", time: "", checkOut: "2027-01-06" });
  assert.equal(initialQuoteFields(services, pets, true, { ...prefill, checkOutDate: "2027-02-03" }).checkOut, "");
  assert.equal(quotePath("place", true, prefill), "/nearby/place/quote?service=hotel&checkInDate=2027-01-03&checkOutDate=2027-01-06");
  assert.deepEqual(readQuotePrefill({ petId: ["duplicate", "duplicate"], ...prefill }), prefill);
});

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
