// 실행: node --test src/features/penpal/text.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { dogFacts, limitText, reasonText, toPenpalDog } = await import("./text.ts");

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
  assert.deepEqual(Object.keys(toPenpalDog(kong, "2026-12-30")), ["petId", "name", "breed", "ageMonths", "weightBandKg", "imageUrl"]);
});

test("상대가 나온 까닭을 이름의 받침에 맞춰 적는다", () => {
  assert.equal(reasonText("weight", "콩이"), "콩이와 몸무게가 비슷해요.");
  assert.equal(reasonText("breed", "구름"), "구름과 견종이 같아요.");
});

test("답장 기한은 설정한 시간대로 적는다", () => {
  assert.deepEqual([10080, 120, 10].map(limitText), ["7일", "2시간", "10분"]);
});
