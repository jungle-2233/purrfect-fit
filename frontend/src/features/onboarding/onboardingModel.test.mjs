// 실행: node --test src/features/onboarding/onboardingModel.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소와 확장자 없는 "./" 주소를 몰라서 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});

const {
  buildClosingCopy,
  buildDogProfileFromDraft,
  changePhoto,
  createInitialOnboardingDraft,
  fillSavedPhotos,
  keepFailedPhotos,
  nextSection,
  resolveAllergyStatus,
  sectionError,
  UNKNOWN_BREED,
} = await import("./onboardingModel.ts");
const { applyAllergyChoice, applySizeTier, applyToggleIngredient, applyWeightText, fillSavedProfile } = await import("./onboardingDraft.ts");
const { imagesOf, isFrontMissing } = await import("../../entities/pet/images.ts");

test("구간만 고르면 몸무게를 추측하지 않고 입력하라고 알린다", () => {
  const draft = applySizeTier(createInitialOnboardingDraft(), 1);
  assert.equal(draft.weightText, "");
  assert.match(sectionError(draft, "size"), /정확한 몸무게/);
  // 이미 적은 몸무게가 그 구간이면 지우지 않는다
  assert.equal(applySizeTier(applyWeightText(draft, "4.25"), 1).weightText, "4.25");
  assert.equal(applySizeTier(applyWeightText(draft, "4.25"), 2).weightText, "");
});

test("몸무게는 소수점 둘째 자리까지 받아 그대로 저장한다", () => {
  for (const text of ["4", "4.2", "4.25", "38.05", " 4.25 "]) {
    const draft = applyWeightText(createInitialOnboardingDraft(), text);
    assert.equal(sectionError(draft, "size"), null, text);
    assert.equal(buildDogProfileFromDraft(draft, null).weightKg, Number(text));
  }
  for (const text of ["", " ", "0", "0.00", "-3", "4.", "4.255", "4,25", "1e2", "네 살"]) {
    assert.notEqual(sectionError(applyWeightText(createInitialOnboardingDraft(), text), "size"), null, text);
  }
});

test("크기와 알레르기에 모두 답해야 마지막이 된다", () => {
  const start = createInitialOnboardingDraft();
  assert.notEqual(sectionError(start, "allergy"), null);
  assert.equal(nextSection(start, "size"), "allergy");
  for (const choice of ["none", "unknown"]) assert.equal(sectionError(applyAllergyChoice(start, choice), "allergy"), null);

  const done = { ...applyWeightText(applyToggleIngredient(start, "연어"), "4"), doneSections: { size: true, allergy: true } };
  assert.equal(sectionError(done, "allergy"), null);
  assert.equal(nextSection(done, "allergy"), undefined);
  // 다 답한 뒤 다시 비우면 그 항목으로 돌려보낸다
  assert.equal(nextSection(applyWeightText(done, ""), "allergy"), "size");
});

test("고른 품종을 저장하고, 모른다고 답하면 null로 저장한다", () => {
  assert.equal(buildDogProfileFromDraft({ ...createInitialOnboardingDraft(), breed: "maltese" }, null).breed, "maltese");
  assert.equal(buildDogProfileFromDraft({ ...createInitialOnboardingDraft(), breed: UNKNOWN_BREED }, null).breed, null);
});

test("알레르기 건너뜀(unknown), 없음(none), 있음(has)을 구분한다", () => {
  const skippedDraft = { ...createInitialOnboardingDraft(), name: "콩이", allergyChoice: "unknown" };
  assert.equal(resolveAllergyStatus(skippedDraft), "unknown");
  assert.equal(buildDogProfileFromDraft(skippedDraft, null).allergyStatus, "unknown");

  const noneDraft = { ...createInitialOnboardingDraft(), name: "콩이", allergyChoice: "none" };
  assert.equal(resolveAllergyStatus(noneDraft), "none");
  assert.equal(buildDogProfileFromDraft(noneDraft, null).allergyStatus, "none");

  const hasDraft = {
    ...createInitialOnboardingDraft(),
    name: "콩이",
    selectedAllergies: ["닭고기"],
    customAllergies: ["오리고기"],
    allergyChoice: "picked",
  };
  const saved = buildDogProfileFromDraft(hasDraft, null);
  assert.equal(saved.allergyStatus, "has");
  assert.deepEqual(saved.allergies, [{ code: null, name: "닭고기" }, { code: null, name: "오리고기" }]);
});

test("화면에 보여 주지 못한 저장된 원료는 지우지 않고 더한다", () => {
  const beef = { code: "beef", name: "소고기" };
  const existing = { ...buildDogProfileFromDraft({ ...createInitialOnboardingDraft(), name: "콩이" }, null), allergyStatus: "has", allergies: [beef] };
  const draft = { ...createInitialOnboardingDraft(), name: "콩이", selectedAllergies: ["소고기", "연어"], allergyChoice: "picked" };
  assert.deepEqual(buildDogProfileFromDraft(draft, existing).allergies, [beef, { code: null, name: "연어" }]);
});

test("완료 문구는 답한 내용만 말한다", () => {
  const start = { ...applyWeightText(createInitialOnboardingDraft(), "4.25"), name: "콩이", discomfortNote: "귀를 긁어요" };
  const has = buildClosingCopy(applyToggleIngredient(start, "곡물"));
  assert.match(has.headline, /4\.25kg 기준 옷부터 맞추고, 곡물은 빼고/);
  assert.doesNotMatch(has.note, /귀를 긁어요|기억/); // 메모는 저장하지 않는다
  assert.match(buildClosingCopy(applyAllergyChoice(start, "none")).headline, /특별히 피할 재료 없이/);
  assert.match(buildClosingCopy(applyAllergyChoice(start, "unknown")).note, /확인 필요/);
});

const savedDog = {
  petId: "kong",
  name: "이전이름",
  breed: "maltese",
  birthDate: "2023-01-01",
  isBirthDateEstimated: false,
  weightKg: 3.85,
  neckCm: 21,
  chestCm: 34,
  backCm: 26,
  allergyStatus: "has",
  allergies: [{ code: "beef", name: "소고기" }, { code: "duck", name: "오리고기" }],
  preferences: { like: ["실내복"], dislike: [] },
  photoUrl: "data:front",
  images: [{ angle: "front", imageUrl: "data:front" }],
};

test("저장된 프로필로 채워 그대로 저장하면 아무것도 바뀌지 않는다", () => {
  const draft = fillSavedProfile(createInitialOnboardingDraft(), savedDog);
  assert.equal(sectionError(draft, "size"), null);
  assert.equal(sectionError(draft, "allergy"), null);
  const { petId, ...saved } = savedDog;
  assert.equal(petId, "kong");
  assert.deepEqual(buildDogProfileFromDraft(draft, savedDog), saved);
});

test("이미 적은 칸은 저장된 값으로 덮어쓰지 않는다", () => {
  const typed = applyAllergyChoice(applyWeightText({ ...createInitialOnboardingDraft(), name: "콩이", breed: "pug" }, "5"), "none");
  const { images, savedImages, ...filled } = fillSavedProfile(typed, savedDog);
  assert.deepEqual(images, savedImages);
  const { images: _images, savedImages: _saved, ...before } = typed;
  void [_images, _saved];
  assert.deepEqual(filled, before);
});

test("채워진 원료를 빼면 저장된 프로필에서도 지운다", () => {
  const opened = fillSavedProfile(createInitialOnboardingDraft(), savedDog);
  const beef = applyToggleIngredient(opened, "소고기");
  assert.deepEqual(buildDogProfileFromDraft(beef, savedDog).allergies, [{ code: "duck", name: "오리고기" }]);
  const unknown = buildDogProfileFromDraft(applyAllergyChoice(opened, "unknown"), savedDog);
  assert.deepEqual([unknown.allergyStatus, unknown.allergies], ["unknown", []]);
});

test("저장된 알레르기가 모름이면 답을 다시 받는다", () => {
  const draft = fillSavedProfile(createInitialOnboardingDraft(), { ...savedDog, allergyStatus: "unknown", allergies: [] });
  assert.notEqual(sectionError(draft, "allergy"), null);
});

const front = { angle: "front", imageUrl: "data:front" };
const left = { angle: "left", imageUrl: "data:left" };
const newDraft = () => ({ ...createInitialOnboardingDraft(), name: "콩이" });
const profileWith = (photos) => ({ ...buildDogProfileFromDraft(newDraft(), null), ...photos });
const openWith = (saved) => fillSavedPhotos(newDraft(), imagesOf(saved));

test("저장된 정면이 있으면 왼쪽만 새로 골라도 저장된다", () => {
  const saved = profileWith({ photoUrl: "data:front", images: [front] });
  const draft = changePhoto(openWith(saved), "left", "data:left");
  assert.equal(isFrontMissing(draft.images), false);
  const merged = buildDogProfileFromDraft(draft, saved);
  assert.deepEqual(merged.images, [front, left]);
  assert.equal(merged.photoUrl, "data:front");
});

test("칸에서 지운 사진은 저장된 프로필에서도 지운다", () => {
  const saved = profileWith({ photoUrl: "data:front", images: [front, left] });
  const withoutLeft = changePhoto(openWith(saved), "left", null);
  assert.deepEqual(buildDogProfileFromDraft(withoutLeft, saved).images, [front]);

  const empty = buildDogProfileFromDraft(changePhoto(withoutLeft, "front", null), saved);
  assert.deepEqual(empty.images, []);
  assert.equal(empty.photoUrl, null);
});

test("photoUrl만 있는 예전 프로필은 정면 칸에 채운다", () => {
  const saved = profileWith({ photoUrl: "data:old", images: [] });
  const draft = openWith(saved);
  assert.deepEqual(draft.images, [{ angle: "front", imageUrl: "data:old" }]);
  assert.equal(buildDogProfileFromDraft(changePhoto(draft, "front", null), saved).photoUrl, null);
});

test("저장된 프로필이 없으면 칸이 비어 있고 고른 사진만 저장한다", () => {
  const draft = fillSavedPhotos(newDraft(), []);
  assert.deepEqual(draft.images, []);
  assert.equal(isFrontMissing(changePhoto(draft, "left", "data:left").images), true);
  assert.deepEqual(buildDogProfileFromDraft(changePhoto(draft, "front", "data:front"), null).images, [front]);
});

test("저장된 사진을 불러오는 동안 먼저 고르거나 지운 방향은 덮어쓰지 않는다", () => {
  const belly = { angle: "belly", imageUrl: "data:belly" };
  const picked = changePhoto(changePhoto(newDraft(), "front", "data:new"), "left", null);
  const filled = fillSavedPhotos(picked, [front, left, belly]);
  assert.deepEqual(filled.images, [belly, { angle: "front", imageUrl: "data:new" }]);
});

test("화면을 연 뒤 다른 곳에서 등록한 사진은 지우지 않는다", () => {
  const draft = changePhoto(fillSavedPhotos(newDraft(), []), "left", "data:left");
  assert.deepEqual(buildDogProfileFromDraft(draft, profileWith({ images: [front] })).images, [front, left]);
});

test("사진 일부만 저장됐으면 실패한 방향만 다시 보낸다", () => {
  const onServer = { angle: "front", imageUrl: "https://bucket.test/front.jpg" };
  const back = { angle: "back", imageUrl: "https://bucket.test/back.jpg" };
  const draft = changePhoto(changePhoto(newDraft(), "front", "data:front"), "left", "data:left");
  const profile = profileWith({ images: [onServer] });
  const kept = keepFailedPhotos(draft, { profile, images: [onServer, left], angles: ["left"] });
  assert.deepEqual(buildDogProfileFromDraft(kept, profile).images, [onServer, left]);
  // 지우지 못한 사진은 다시 지운다
  const deleted = keepFailedPhotos(draft, { profile: profileWith({ images: [onServer, back] }), images: [onServer], angles: ["back"] });
  assert.deepEqual(buildDogProfileFromDraft(deleted, profileWith({ images: [onServer, back] })).images, [onServer]);
});

test("사진만 실패한 뒤 방금 저장한 원료를 빼고 다시 저장하면 지운다", () => {
  const draft = applyToggleIngredient(applyToggleIngredient(newDraft(), "닭고기"), "연어");
  const profile = { ...buildDogProfileFromDraft(draft, null), petId: "kong" };
  const kept = keepFailedPhotos(draft, { profile, images: [front], angles: ["front"] });
  assert.deepEqual(buildDogProfileFromDraft(applyToggleIngredient(kept, "연어"), profile).allergies, [{ code: null, name: "닭고기" }]);
});
