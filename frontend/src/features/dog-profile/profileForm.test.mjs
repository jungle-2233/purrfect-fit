// 실행: node --test src/features/dog-profile/profileForm.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { ageOn } = await import("../../lib/date.ts");
const { emptyForm, toForm, toProfile, validate } = await import("./profileForm.ts");

const today = "2026-12-24";
const kong = { ...emptyForm, name: "콩이" };

test("모르는 치수는 0이 아니라 null로 저장한다", () => {
  assert.deepEqual(validate(kong, today), {});
  assert.equal(toProfile(kong, null, today).chestCm, null);
});

test("0, 음수, 글자는 치수로 받지 않는다", () => {
  for (const chestCm of ["0", "-3", "abc", "1e3", "38cm"]) {
    assert.ok(validate({ ...kong, chestCm }, today).chestCm, chestCm);
  }
  assert.equal(validate({ ...kong, chestCm: "38.5" }, today).chestCm, undefined);
});

test("나이만 알면 추정한 생일로 저장하고, 다시 저장해도 날짜가 밀리지 않는다", () => {
  const saved = toProfile({ ...kong, age: "3" }, null, today);
  assert.equal(saved.birthDate, "2023-12-24");
  assert.equal(saved.isBirthDateEstimated, true);
  const later = "2027-06-01";
  assert.equal(toProfile(toForm(saved, later), saved, later).birthDate, "2023-12-24");
});

test("생일이 지나야 한 살을 더한다", () => {
  assert.equal(ageOn("2020-12-25", today), 5);
  assert.equal(ageOn("2020-12-24", today), 6);
});

test("알레르기가 있다면 원료가 필요하고, 없음으로 바꾸면 원료를 저장하지 않는다", () => {
  assert.ok(validate({ ...kong, allergyStatus: "has" }, today).allergies);
  const none = { ...kong, allergyStatus: "none", allergies: ["닭"] };
  assert.deepEqual(toProfile(none, null, today).allergies, []);
});
