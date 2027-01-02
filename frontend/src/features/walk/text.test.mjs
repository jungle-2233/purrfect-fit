// 실행: node --test src/features/walk/text.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { blockReason, dayOptions, greetingCounts, greetingText, matchText, seatsLeft, startError, startOf, weightRange } from "./text.ts";

const temper = { walkGreeting: "friendly", walkBite: "no", walkPace: "slow", walkMinutes: 40 };
const dog = (weightBandKg, walkGreeting = "friendly") => ({ weightBandKg, walkGreeting });
const walk = (change) => ({ capacity: 5, weightLimit: "up_to_5", allowsReactive: false, role: null, dogs: [dog(3), dog(4, "shy"), dog(5)], ...change });

test("조건에 맞지 않으면 신청할 수 없는 까닭을 알려 준다", () => {
  assert.equal(blockReason(walk(), 5, temper), null);
  assert.equal(blockReason(walk(), 5.1, temper), "5kg까지만 참가할 수 있어요.");
  assert.equal(blockReason(walk({ weightLimit: "from_10" }), 10, temper), null);
  assert.equal(blockReason(walk({ weightLimit: "from_10" }), 9.9, temper), "10kg 이상만 참가할 수 있어요.");
  assert.equal(blockReason(walk({ capacity: 3 }), 4, temper), "자리가 다 찼어요.");
});

test("몸무게를 모르면 체중을 정하지 않은 모임만 신청할 수 있다", () => {
  assert.match(blockReason(walk(), null, temper), /몸무게를 먼저 등록/);
  assert.equal(blockReason(walk({ weightLimit: "any" }), null, temper), null);
});

test("입질 경험이 있거나 달려드는 강아지는 받는 모임에만 간다. 모름과 입력 전은 막지 않는다", () => {
  assert.match(blockReason(walk(), 4, { ...temper, walkBite: "yes" }), /받지 않는/);
  assert.match(blockReason(walk(), 4, { ...temper, walkGreeting: "reactive" }), /받지 않는/);
  assert.equal(blockReason(walk({ allowsReactive: true }), 4, { ...temper, walkBite: "yes" }), null);
  assert.equal(blockReason(walk(), 4, { ...temper, walkBite: "unknown", walkGreeting: "unknown" }), null);
  assert.equal(blockReason(walk(), 4, null), null);
});

test("내 강아지가 참가하면 남은 자리가 하나 준다", () => {
  assert.deepEqual([null, "guest", "host"].map((role) => seatsLeft(walk({ role }))), [2, 1, 1]);
});

test("참가 강아지를 우리 아이와 견줘 사실만 적는다", () => {
  assert.equal(matchText(walk(), 4.8), "세 마리 모두 저랑 체중이 비슷해요.");
  assert.equal(matchText(walk({ dogs: [dog(4), dog(14)] }), 4.8), "저보다 큰 친구가 있어요.");
  assert.equal(matchText(walk({ dogs: [dog(4), dog(9)] }), 10), "두 마리 중 한 마리가 저랑 비슷해요.");
  assert.equal(matchText(walk(), null), "세 마리가 함께 걸어요.");
  assert.equal(greetingText(walk()), "한 마리는 낯을 가려서 천천히 인사할게요.");
  assert.equal(greetingText(walk({ dogs: [dog(3, "shy"), dog(7, "reactive")] })), "짖거나 달려드는 친구가 있어요.");
  assert.equal(greetingText(walk({ allowsReactive: true, dogs: [dog(3)] })), "입질 경험이 있거나 달려드는 친구도 올 수 있어요.");
  assert.equal(greetingText(walk({ dogs: [dog(3)] })), "다른 강아지와 잘 어울리는 친구들이에요.");
  assert.equal(weightRange(walk()), "3~5kg대");
  assert.equal(greetingCounts(walk()), "잘 어울려요 2 · 낯가려요 1");
});

test("몸무게를 등록하지 않은 강아지가 있으면 모른다고 적고 추측하지 않는다", () => {
  assert.equal(matchText(walk({ dogs: [dog(null)] }), 4.8), "한 마리가 함께 걸어요.");
  assert.equal(matchText(walk({ dogs: [dog(4), dog(null)] }), 4.8), "두 마리 중 한 마리가 저랑 비슷해요.");
  assert.equal(matchText(walk({ dogs: [dog(4), dog(null)] }), 12), "두 마리가 함께 걸어요.");
  assert.equal(weightRange(walk({ dogs: [dog(4), dog(null)] })), "4kg대 · 모름 1");
  assert.equal(weightRange(walk({ dogs: [dog(null)] })), "모름");
});

test("오늘부터 7일 뒤까지, 지나지 않은 시간에만 연다", () => {
  const now = new Date(2026, 11, 30, 15);
  assert.deepEqual(dayOptions(now).map(({ label }) => label), ["오늘", "31일 목", "1일 금", "2일 토", "3일 일", "4일 월", "5일 화", "6일 수"]);
  assert.match(startError(startOf(now, 0, "14:00"), now), /지난 시간/);
  assert.equal(startError(startOf(now, 0, "16:00"), now), null);
  assert.equal(startError(startOf(now, 7, "23:59"), now), null);
  assert.match(startError(startOf(now, 8, "00:00"), now), /7일 뒤/);
});
