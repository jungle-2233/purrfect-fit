// 실행: node --test src/features/penpal/text.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { dogFacts, limitText, reasonText, takesSlot, threadText, timeText, toPenpalDog } = await import("./text.ts");

const kong = {
  petId: "1", name: "콩이", breed: "maltese", birthDate: "2023-12-24", isBirthDateEstimated: true, weightKg: 4.8,
  neckCm: 24, chestCm: 38, backCm: 30, allergyStatus: "none", allergies: [], preferences: { like: [], dislike: [] }, photoUrl: null, images: [],
};
const facts = (change) => dogFacts(toPenpalDog({ ...kong, ...change }, "2026-12-30"));

test("정확한 몸무게 대신 몸무게대를 보여 준다", () => {
  assert.equal(facts(), "말티즈 · 3살 · 4kg대");
  assert.equal(facts({ birthDate: "2026-06-24", weightKg: 0.8 }), "말티즈 · 6개월 · 1kg 미만");
});

test("모르는 값은 빼고 보여 준다", () => {
  assert.equal(facts({ breed: null, birthDate: null }), "4kg대");
  assert.equal(facts({ breed: null, birthDate: null, weightKg: null }), "");
});

test("상대에게는 정해진 값만 보인다", () => {
  assert.deepEqual(Object.keys(toPenpalDog(kong, "2026-12-30")), ["petId", "name", "breed", "ageMonths", "weightBandKg", "imageUrl", "customModelId"]);
});

test("상대가 나온 까닭을 이름의 받침에 맞춰 적는다", () => {
  assert.equal(reasonText("weight", "콩이"), "콩이와 몸무게가 비슷해요.");
  assert.equal(reasonText("breed", "구름"), "구름과 견종이 같아요.");
});

test("답장 기한은 설정한 시간대로 적는다", () => {
  assert.deepEqual([10080, 120, 10].map(limitText), ["7일", "2시간", "10분"]);
});

const now = new Date(2026, 11, 30, 21, 0);
const at = (...time) => new Date(...time).toISOString();

test("편지 시각은 오늘, 어제, 날짜로 적는다", () => {
  assert.equal(timeText(at(2026, 11, 30, 0, 5), now), "오늘 오전 12:05");
  assert.equal(timeText(at(2026, 11, 29, 20, 10), now), "어제 오후 8:10");
  assert.equal(timeText(at(2027, 0, 6, 9, 5), now), "1월 6일 오전 9:05");
  assert.equal(timeText(at(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1)), "어제 오후 11:59");
});

test("편지함에는 펜팔마다 지금 할 일을 적는다", () => {
  const line = (thread, lastLetter) =>
    threadText({ status: "active", isFirstMine: true, ...thread, lastLetter: { isMine: false, isRead: false, createdAt: at(2026, 11, 30, 15), ...lastLetter } }, now);
  assert.equal(line(), "오늘 편지가 왔어요");
  assert.equal(line({}, { isRead: true }), "답장을 써 보세요");
  assert.equal(line({}, { isMine: true }), "오늘 편지를 보냈어요");
  assert.equal(line({ status: "waiting" }, { isMine: true }), "답장을 기다리고 있어요");
  assert.equal(line({ status: "waiting", isFirstMine: false }), "답장하면 펜팔이 돼요");
});

test("정지된 회원에게는 받은 첫 편지만 답장할 수 없다고 적는다", () => {
  const line = (thread) => threadText({ ...thread, lastLetter: { isMine: false, isRead: true, createdAt: at(2026, 11, 30, 15) } }, now, true);
  assert.equal(line({ status: "waiting", isFirstMine: false }), "지금은 답장할 수 없어요");
  assert.equal(line({ status: "active", isFirstMine: true }), "답장을 써 보세요");
});

test("받은 첫 편지는 답장하기 전까지 펜팔 자리를 쓰지 않는다", () => {
  assert.equal(takesSlot({ status: "waiting", isFirstMine: false }), false);
  assert.equal(takesSlot({ status: "waiting", isFirstMine: true }), true);
  assert.equal(takesSlot({ status: "active", isFirstMine: false }), true);
});

test("끝난 펜팔은 자리를 쓰지 않고, 편지함에서 끝났다고만 알린다", () => {
  const ended = { status: "ended", isFirstMine: true, lastLetter: { isMine: false, isRead: false, createdAt: at(2026, 11, 30, 15) } };
  assert.equal(takesSlot(ended), false);
  assert.equal(threadText(ended, now), "펜팔이 끝났어요");
});
