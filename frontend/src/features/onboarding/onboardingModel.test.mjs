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
  createInitialOnboardingDraft,
  getNeedsCtaLabel,
  getStackHeaderCopy,
  resolveAllergyStatus,
  resolveSizeTierIndexForKg,
} = await import("./onboardingModel.ts");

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
  assert.deepEqual(saved.allergies, ["닭고기", "오리고기"]);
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
    breed: "말티즈",
    birthDate: "2023-01-01",
    isBirthDateEstimated: false,
    weightKg: 3.8,
    neckCm: 21,
    chestCm: 34,
    backCm: 26,
    allergyStatus: "has",
    allergies: ["소고기"],
    preferences: ["실내복"],
    photoUrl: null,
    images: [],
  };
  const draft = { ...createInitialOnboardingDraft(), name: "콩이" };
  const merged = buildDogProfileFromDraft(draft, existing);

  assert.equal(merged.name, "콩이");
  assert.equal(merged.breed, "말티즈");
  assert.equal(merged.weightKg, 3.8);
  assert.equal(merged.chestCm, 34);
  assert.equal(merged.allergyStatus, "has");
  assert.deepEqual(merged.allergies, ["소고기"]);
  assert.deepEqual(merged.preferences, ["실내복"]);
});

test("이미 저장한 사진은 새로 고른 방향만 바꾸고 photoUrl에는 정면을 넣는다", () => {
  const existing = {
    ...buildDogProfileFromDraft({ ...createInitialOnboardingDraft(), name: "콩이" }, null),
    photoUrl: "data:old-front",
    images: [{ angle: "belly", imageUrl: "data:old-belly" }],
  };
  const draft = { ...createInitialOnboardingDraft(), name: "콩이" };
  assert.equal(buildDogProfileFromDraft(draft, existing).photoUrl, "data:old-front");

  const merged = buildDogProfileFromDraft({ ...draft, images: [{ angle: "front", imageUrl: "data:new" }] }, existing);
  assert.equal(merged.photoUrl, "data:new");
  assert.deepEqual(merged.images.map(({ angle }) => angle).sort(), ["belly", "front"]);
});
