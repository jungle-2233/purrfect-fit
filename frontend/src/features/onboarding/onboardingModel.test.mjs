// 실행: node --test src/features/onboarding/onboardingModel.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});

const {
  buildClosingCopy,
  buildDogProfileFromDraft,
  changePhoto,
  createInitialOnboardingDraft,
  fillSavedPhotos,
  keepFailedPhotos,
  getNeedsCtaLabel,
  getStackHeaderCopy,
  resolveAllergyStatus,
  resolveSizeTierIndexForKg,
  skipPhotos,
} = await import("./onboardingModel.ts");
const { imagesOf, isFrontMissing } = await import("../../entities/pet/images.ts");

test("3개 이상 선택하면 조사 '만'을 뺀다", () => {
  assert.equal(getNeedsCtaLabel(1), "1개만 설정하기");
  assert.equal(getNeedsCtaLabel(2), "2개만 설정하기");
  assert.equal(getNeedsCtaLabel(3), "3개 설정하기");

  assert.equal(getStackHeaderCopy("콩이", 1), "콩이, 이것만 알려주세요");
  assert.equal(getStackHeaderCopy("콩이", 2), "고르신 2가지만 가볍게 볼게요");
  assert.equal(getStackHeaderCopy("콩이", 3), "고르신 3가지 가볍게 볼게요");
});

test("대략 구간만 고르면 weightKg를 추측해 채우지 않고 null로 둔다", () => {
  const draft = { ...createInitialOnboardingDraft(), name: "콩이", needs: ["size"], sizeTierIdx: 1 };
  const profile = buildDogProfileFromDraft(draft, null);

  assert.equal(profile.name, "콩이");
  assert.equal(profile.weightKg, null);
});

test("상세 슬라이더로 kg를 입력한 경우에만 weightKg로 저장한다", () => {
  const draft = {
    ...createInitialOnboardingDraft(),
    name: "콩이",
    needs: ["size"],
    sizeTierIdx: resolveSizeTierIndexForKg(4.5),
    exactKg: 4.5,
  };
  const profile = buildDogProfileFromDraft(draft, null);

  assert.equal(draft.sizeTierIdx, 1);
  assert.equal(profile.weightKg, 4.5);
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

test("고른 원료는 저장된 원료에 더한다", () => {
  const beef = { code: "beef", name: "소고기" };
  const existing = { ...buildDogProfileFromDraft({ ...createInitialOnboardingDraft(), name: "콩이" }, null), allergyStatus: "has", allergies: [beef] };
  const draft = { ...createInitialOnboardingDraft(), name: "콩이", selectedAllergies: ["소고기", "연어"], allergyChoice: "picked" };
  assert.deepEqual(buildDogProfileFromDraft(draft, existing).allergies, [beef, { code: null, name: "연어" }]);
});

test("비워 둔 항목은 상업용 안내 문구로 나중에 채우도록 알린다", () => {
  const draft = {
    ...createInitialOnboardingDraft(),
    name: "콩이",
    needs: ["allergy"],
    selectedAllergies: ["닭고기"],
    discomfortNote: "닭고기 먹으면 귀를 긁어요",
    images: [{ angle: "front", imageUrl: "data:image/jpeg;base64,abc" }],
    photoConfirmed: true,
  };
  const copy = buildClosingCopy(draft);

  assert.match(copy.headline, /닭고기는 빼고/);
  assert.match(copy.note, /3D 모습은 계속 준비 중이에요/);
  assert.match(copy.note, /사이즈는 나중에 채우면 그때부터 맞춰드려요/);
  assert.match(copy.note, /귀를 긁어요/);
});

test("받침이 있는 제외 재료에는 조사 '은'을 붙인다", () => {
  const draft = {
    ...createInitialOnboardingDraft(),
    name: "콩이",
    needs: ["allergy"],
    selectedAllergies: ["곡물"],
  };
  const copy = buildClosingCopy(draft);

  assert.match(copy.headline, /곡물은 빼고/);
});

test("사이즈와 피할 재료를 모두 비워 두면 자연스러운 조사로 안내한다", () => {
  const draft = { ...createInitialOnboardingDraft(), name: "콩이" };
  const copy = buildClosingCopy(draft);

  assert.match(copy.note, /사이즈와 피할 재료는 나중에 채우면 그때부터 맞춰드려요/);
});

test("기존 프로필의 치수와 성향을 덮어쓰지 않고 유지한다", () => {
  const existing = {
    name: "이전이름",
    breed: "maltese",
    birthDate: "2023-01-01",
    isBirthDateEstimated: false,
    weightKg: 3.8,
    neckCm: 21,
    chestCm: 34,
    backCm: 26,
    allergyStatus: "has",
    allergies: [{ code: "beef", name: "소고기" }],
    preferences: { like: ["실내복"], dislike: [] },
    photoUrl: null,
    images: [],
  };
  const draft = { ...createInitialOnboardingDraft(), name: "콩이" };
  const merged = buildDogProfileFromDraft(draft, existing);

  assert.equal(merged.name, "콩이");
  assert.equal(merged.breed, "maltese");
  assert.equal(merged.weightKg, 3.8);
  assert.equal(merged.chestCm, 34);
  assert.equal(merged.allergyStatus, "has");
  assert.deepEqual(merged.allergies, [{ code: "beef", name: "소고기" }]);
  assert.deepEqual(merged.preferences, { like: ["실내복"], dislike: [] });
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

test("사진을 건너뛰면 저장된 사진이 그대로 남는다", () => {
  const saved = profileWith({ photoUrl: "data:front", images: [front, left] });
  const changed = changePhoto(changePhoto(openWith(saved), "front", "data:new"), "left", null);
  assert.deepEqual(buildDogProfileFromDraft(skipPhotos(changed), saved).images, [front, left]);
  // 저장된 사진을 못 불러온 채 건너뛰어도 남는다
  assert.deepEqual(buildDogProfileFromDraft(skipPhotos(newDraft()), saved).images, [front, left]);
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
