// 실행: node --test src/features/seller/consults.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소와 확장자 없는 주소를 몰라서 src/ 아래 .ts 파일로 바꿔 준다.
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { answerDeadline, consultTitle, groupConsults, pastLabel } = await import("./consults.ts");
const { petFacts } = await import("./petFacts.ts");

const consult = (consultId, values) => ({ consultId, isMine: false, answerBy: null, status: "sent", ...values });
const ids = (list) => list.map(({ consultId }) => consultId);

test("답할 상담은 기한이 가까운 것부터, 나머지는 맡을 수 있는 상담과 지난 상담으로 나눈다", () => {
  const late = consult("late", { isMine: true, answerBy: "2027-01-01T09:00:00Z" });
  const soon = consult("soon", { isMine: true, answerBy: "2027-01-01T05:00:00Z" });
  const handedOver = consult("handed-over", { status: "asked" });
  const groups = groupConsults({
    open: [consult("new"), soon, handedOver], // 맡은 지 5시간이 지난 우리 상담은 open에도 온다
    mine: [late, soon, handedOver, consult("done", { isMine: true, status: "done" })],
  });
  assert.deepEqual(ids(groups.writing), ["soon", "late"]);
  assert.deepEqual(ids(groups.claimable), ["new", "handed-over"]);
  assert.deepEqual(ids(groups.past), ["done"]);
});

test("기한이 지나면 남은 시간 대신 지났다고 알린다", () => {
  const now = Date.parse("2027-01-01T05:00:00Z");
  assert.equal(answerDeadline("2027-01-01T08:20:00Z", now), "3시간 20분 안에 답해 주세요");
  assert.equal(answerDeadline("2027-01-01T10:00:00Z", now + 1000), "5시간 안에 답해 주세요");
  assert.equal(answerDeadline("2027-01-01T05:00:30Z", now), "1분 안에 답해 주세요");
  assert.equal(answerDeadline("2027-01-01T05:00:00Z", now), "답할 시간이 지났어요");
});

test("제목과 지난 상담의 상태", () => {
  assert.equal(consultTitle({ pet: { name: "콩이" }, topic: "diarrhea" }), "콩이 · 설사");
  assert.equal(consultTitle({ pet: { name: "콩이" }, topic: null }), "콩이");
  assert.equal(pastLabel({ status: "asked" }), "다른 병원이 이어서 답해요");
  assert.equal(pastLabel({ status: "answered" }), "답변했어요");
});

test("상담에는 없는 성별과 중성화를 모름으로 적지 않는다", () => {
  const pet = { breed: null, birthDate: null, isBirthDateEstimated: false, weightKg: null, allergyStatus: "unknown", allergies: [] };
  assert.deepEqual(petFacts(pet, "2027-01-01").map(({ label }) => label), ["견종", "체중", "나이", "알레르기"]);
});
