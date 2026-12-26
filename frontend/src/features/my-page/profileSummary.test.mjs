// 실행: node --test src/features/my-page/profileSummary.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { basicInfo, toStandards } = await import("./profileSummary.ts");

const kong = {
  name: "콩이", breed: "maltese", birthDate: "2019-12-24", isBirthDateEstimated: true, weightKg: 4.2,
  neckCm: 24, chestCm: 38, backCm: 30, allergyStatus: "has", allergies: [{ code: "chicken", name: "닭" }],
  preferences: { like: ["연어 간식"], dislike: ["다리 끼우는 옷"] }, photoUrl: null,
};

test("모르는 기본 정보는 빼고 보여 준다", () => {
  assert.equal(basicInfo(kong, "2026-12-24"), "약 7살 · 말티즈 · 4.2kg");
  assert.equal(basicInfo({ ...kong, birthDate: "2026-06-24" }, "2026-12-24"), "약 6개월 · 말티즈 · 4.2kg");
  assert.equal(basicInfo({ ...kong, birthDate: null, breed: null }, "2026-12-24"), "4.2kg");
  assert.equal(basicInfo({ ...kong, birthDate: null, breed: null, weightKg: null }, "2026-12-24"), "");
});

test("다 알면 채우라고 하지 않는다", () => {
  assert.deepEqual(toStandards(kong).map(({ action }) => action), [undefined, undefined, undefined]);
  assert.equal(toStandards(kong)[2].value, "연어 간식 외 1개");
});

test("알레르기는 이름으로, 싫어하는 것은 앞에 표시를 붙여 보여 준다", () => {
  assert.equal(toStandards(kong)[1].value, "닭");
  assert.equal(toStandards({ ...kong, preferences: { like: [], dislike: ["다리 끼우는 옷"] } })[2].value, "싫어함: 다리 끼우는 옷");
});

test("모르는 치수가 있으면 그 칸으로 보낸다", () => {
  const [one] = toStandards({ ...kong, chestCm: null });
  assert.equal(one.value, "목 24cm · 가슴 모름 · 등 30cm");
  assert.deepEqual(one.action, { label: "가슴둘레 넣기", href: "/dog-profile#chestCm" });
  const [all] = toStandards({ ...kong, neckCm: null, chestCm: null, backCm: null });
  assert.equal(all.state, "3개 중 0개 입력");
  assert.deepEqual(all.action, { label: "빠진 치수 넣기", href: "/dog-profile#neckCm" });
});

test("알레르기를 모르는 것과 없는 것을 구분한다", () => {
  assert.equal(toStandards({ ...kong, allergyStatus: "none", allergies: [] })[1].value, "없음");
  const unknown = toStandards({ ...kong, allergyStatus: "unknown", allergies: [] })[1];
  assert.equal(unknown.value, "모름");
  assert.equal(unknown.action.href, "/dog-profile#allergyStatus");
});
