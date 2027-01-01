// 실행: node --test src/features/seller/reservations.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { actionsOf, dayOf, deadlineText, scheduleOf, slotText, statusOf, stayText, waitingOf, weekOf } = await import("./reservations.ts");
const { petFacts } = await import("./petFacts.ts");

const at = (time) => Date.parse(`${time}+09:00`);
const cut = (values) => ({
  reservationId: "a", serviceType: "grooming", status: "confirmed", approvalExpiresAt: null,
  startAt: "2027-01-02T11:00:00+09:00", endAt: "2027-01-02T13:00:00+09:00", ...values,
});
const room = cut({ serviceType: "hotel", startAt: "2027-01-02T15:00:00+09:00", endAt: "2027-01-04T11:00:00+09:00" });
const request = cut({ status: "pending", approvalExpiresAt: "2027-01-02T10:20:00+09:00" });

test("날짜는 한국 시간으로 나누고 한 주는 월요일에 시작한다", () => {
  assert.equal(dayOf("2027-01-01T15:00:00Z"), "2027-01-02");
  assert.equal(dayOf("2027-01-01T14:59:00Z"), "2027-01-01");
  const week = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
  assert.deepEqual(weekOf("2026-12-28"), week);
  assert.deepEqual(weekOf("2027-01-03"), week);
});

test("서버가 받아 주는 때에만 처리할 수 있다", () => {
  assert.deepEqual(actionsOf(request, at("2027-01-02T10:19:00")), ["rejected", "confirmed"]);
  assert.deepEqual(actionsOf(request, at("2027-01-02T10:20:00")), []);
  assert.deepEqual(actionsOf(cut(), at("2027-01-02T10:59:00")), ["canceled"]);
  assert.deepEqual(actionsOf(cut(), at("2027-01-02T12:59:00")), ["no_show"]);
  assert.deepEqual(actionsOf(cut(), at("2027-01-02T13:00:00")), ["no_show", "completed"]);
  assert.deepEqual(actionsOf(cut({ status: "completed" }), at("2027-01-03T00:00:00")), []);
});

test("확정한 예약은 시각에 따라 다르게 보여 준다", () => {
  const label = (time) => statusOf(cut(), at(time)).label;
  assert.deepEqual(["2027-01-02T10:00:00", "2027-01-02T11:00:00", "2027-01-02T13:00:00"].map(label), ["확정", "이용 중", "처리 필요"]);
  assert.equal(statusOf(request, at("2027-01-02T10:20:00")).label, "기한 지남");
});

test("답할 신청은 기한이 가까운 것부터, 지난 것은 뺀다", () => {
  const later = { ...request, reservationId: "b", approvalExpiresAt: "2027-01-02T20:00:00+09:00" };
  const waiting = (time) => waitingOf([later, cut(), request], at(time)).map((one) => one.reservationId);
  assert.deepEqual(waiting("2027-01-02T09:00:00"), ["a", "b"]);
  assert.deepEqual(waiting("2027-01-02T11:00:00"), ["b"]);
});

test("호텔은 머무는 날마다 나오고 취소된 예약은 따로 나눈다", () => {
  const all = [room, cut({ status: "canceled" })];
  const count = (day) => { const { active, canceled } = scheduleOf(all, day); return [active.length, canceled.length]; };
  assert.deepEqual(["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"].map(count), [[0, 0], [1, 1], [1, 0], [1, 0], [0, 0]]);
  assert.deepEqual(["2027-01-02", "2027-01-03", "2027-01-04"].map((day) => slotText(room, day)), ["입실 오후 3:00", "숙박 중", "퇴실 오전 11:00"]);
});

test("이용 시간과 기한을 읽기 쉽게 적는다", () => {
  assert.equal(stayText(cut()), "1월 2일 (토) 오전 11:00 ~ 오후 1:00");
  assert.equal(stayText(room), "1월 2일 (토) 오후 3:00 ~ 1월 4일 (월) 오전 11:00");
  const deadline = (now) => deadlineText(request.approvalExpiresAt, at(now));
  assert.deepEqual(deadline("2027-01-02T10:00:00"), { text: "20분 안에 답해 주세요", isSoon: true });
  assert.deepEqual(deadline("2027-01-02T07:00:00"), { text: "3시간 안에 답해 주세요", isSoon: true });
  assert.deepEqual(deadline("2027-01-02T01:00:00"), { text: "오늘 오전 10:20까지", isSoon: false });
  assert.deepEqual(deadline("2027-01-01T11:00:00"), { text: "내일 오전 10:20까지", isSoon: false });
});

test("강아지 정보는 모르는 값과 없는 값을 나눈다", () => {
  const pet = {
    breed: "maltese", weightKg: 4.5, gender: "female", birthDate: "2022-05-01", isBirthDateEstimated: true,
    neuterStatus: "neutered", allergyStatus: "has", allergies: ["닭", "연어"],
  };
  const values = (changes) => petFacts({ ...pet, ...changes }, "2027-01-02").map(({ value }) => value);
  assert.deepEqual(values(), ["말티즈", "4.5kg", "약 4살", "여아", "했어요", "닭, 연어"]);
  assert.deepEqual(
    values({ breed: null, weightKg: null, gender: "unknown", birthDate: null, neuterStatus: "unknown", allergyStatus: "unknown", allergies: [] }),
    ["모름", "모름", "모름", "모름", "모름", "확인 안 됨"],
  );
  assert.equal(values({ allergyStatus: "none", allergies: [] }).at(-1), "없음");
});
