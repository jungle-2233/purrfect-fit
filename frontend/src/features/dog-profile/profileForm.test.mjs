// 실행: node --test src/features/dog-profile/profileForm.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소를 몰라서 src/ 아래 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { ageOn, monthsOn } = await import("../../lib/date.ts");
const { emptyForm, missingInfo, toForm, toProfile, validate, validateStep } = await import("./profileForm.ts");
const { hugeNumbers } = await import("../../entities/pet/numberFields.ts");
const { changesOf } = await import("../../entities/pet/changes.ts");

const today = "2026-12-24";
const kong = { ...emptyForm, name: "콩이" };

test("성별과 중성화 여부는 모름으로 시작하고 수정한 값만 저장한다", () => {
  const saved = { petId: "kong", ...toProfile(kong, null, today) };
  assert.equal(saved.gender, "unknown");
  assert.equal(saved.neuterStatus, "unknown");

  const form = toForm(saved, today);
  const selected = toProfile({ ...form, gender: "female", neuterStatus: "intact" }, saved, today);
  assert.deepEqual(changesOf(selected, saved, saved), { gender: "female", neuterStatus: "intact" });

  const reloaded = { ...saved, ...selected };
  const restored = toForm(reloaded, today);
  assert.equal(restored.gender, "female");
  assert.equal(restored.neuterStatus, "intact");
  const updated = toProfile({ ...restored, gender: "unknown" }, reloaded, today);
  assert.deepEqual(changesOf(updated, reloaded, { ...reloaded, neuterStatus: "neutered" }), { gender: "unknown" });
});

test("모르는 치수는 0이 아니라 null로 저장한다", () => {
  assert.deepEqual(validate(kong, today), {});
  assert.equal(toProfile(kong, null, today).chestCm, null);
});

test("처음 등록할 때만 몸무게가 꼭 필요하다", () => {
  assert.deepEqual(Object.keys(validate(kong, today, true)), ["weightKg"]);
  assert.deepEqual(validate({ ...kong, weightKg: "4.25" }, today, true), {});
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

test("한 살이 안 된 아이는 개월로 저장하고 다시 보여 준다", () => {
  const saved = toProfile({ ...kong, age: "6", ageUnit: "month" }, null, today);
  assert.equal(saved.birthDate, "2026-06-24");
  const form = toForm(saved, today);
  assert.deepEqual([form.age, form.ageUnit], ["6", "month"]);
  assert.equal(toProfile(toForm(saved, "2027-01-02"), saved, "2027-01-02").birthDate, "2026-06-24");
  assert.equal(toForm(saved, "2027-06-24").ageUnit, "year");
});

test("없는 날짜가 되면 그달의 마지막 날로 맞춘다", () => {
  const birthDate = (age, ageUnit, on) => toProfile({ ...kong, age, ageUnit }, null, on).birthDate;
  assert.equal(birthDate("3", "month", "2026-05-31"), "2026-02-28");
  assert.equal(birthDate("1", "year", "2028-02-29"), "2027-02-28");
  assert.equal(monthsOn("2026-02-28", "2026-05-31"), 3);
});

test("단계마다 그 단계의 칸만 확인한다", () => {
  const form = { ...emptyForm, allergyStatus: "has", chestCm: "abc" };
  assert.deepEqual(Object.keys(validateStep(form, 1, today)), ["name"]);
  assert.deepEqual(Object.keys(validateStep(form, 2, today)), ["allergies"]);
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

test("저장된 원료의 코드는 지키고, 새로 적은 원료의 코드는 서버에 맡긴다", () => {
  const chicken = { code: "chicken", name: "닭" };
  const saved = { ...toProfile(kong, null, today), allergyStatus: "has", allergies: [chicken] };
  const form = toForm(saved, today);
  assert.deepEqual(form.allergies, ["닭"]);
  assert.deepEqual(toProfile({ ...form, allergies: ["닭", "오리"] }, saved, today).allergies, [chicken, { code: null, name: "오리" }]);
});

test("너무 큰 치수는 이번에 고친 것만 다시 묻는다", () => {
  const next = toProfile({ ...kong, chestCm: "380", neckCm: "100" }, null, today);
  assert.deepEqual(hugeNumbers(next, null), ["가슴둘레 380cm"]);
  assert.deepEqual(hugeNumbers(next, next), []);
});

test("photoUrl에는 정면 사진이 들어가고, 정면을 지우면 비운다", () => {
  const front = { angle: "front", imageUrl: "data:front" };
  const saved = toProfile({ ...kong, images: [front] }, null, today);
  assert.equal(saved.photoUrl, "data:front");
  assert.equal(toProfile({ ...kong, images: [] }, saved, today).photoUrl, null);
  assert.deepEqual(toForm({ ...saved, images: [] }, today).images, [front]); // 예전 프로필
});

test("빠진 정보만 먼저 채울 칸과 함께 알려 준다", () => {
  const fields = (form) => missingInfo(form).map(({ field, label }) => `${field} ${label}`);
  assert.deepEqual(fields(kong), ["chestCm 치수", "allergyStatus 알레르기", "images 정면 사진"]);
  const filled = { ...kong, chestCm: "38", neckCm: "24", backCm: "30", allergyStatus: "none", images: [{ angle: "front", imageUrl: "data:front" }] };
  assert.deepEqual(fields(filled), []);
  assert.deepEqual(fields({ ...filled, neckCm: " " }), ["neckCm 목둘레"]);
});
