import type { PhotoSaveError } from "@/entities/pet/api";
import { imagesOf, imageUrlOf, setImage } from "@/entities/pet/images";
import type { AllergyStatus, DogProfile, DogProfileInput, PetAllergy, PetImage, PetImageAngle } from "@/entities/pet/types";
import type { OnboardingClosingCopy, OnboardingDraft, OnboardingNeed, SizeTierOption } from "./types";

/** 둘 다 답해야 마칠 수 있다. */
export const NEED_ORDER: OnboardingNeed[] = ["size", "allergy"];

/** 품종을 모른다고 답한 값. 안 고른 것과 구분하고, 저장할 때는 null로 바꾼다. */
export const UNKNOWN_BREED = "unknown";

export const DEFAULT_INGREDIENTS = ["닭고기", "소고기", "연어", "곡물", "유제품"] as const;

export const SIZE_TIERS: SizeTierOption[] = [
  { key: "xs", label: "아주 작아요", rangeLabel: "3kg 미만", minKg: 1, maxKg: 2.9, defaultSliderKg: 2.0 },
  { key: "s", label: "작은 편", rangeLabel: "3~6kg", minKg: 3, maxKg: 5.9, defaultSliderKg: 4.5 },
  { key: "m", label: "중간 정도", rangeLabel: "6~15kg", minKg: 6, maxKg: 14.9, defaultSliderKg: 9.5 },
  { key: "l", label: "큰 편", rangeLabel: "15kg 이상", minKg: 15, maxKg: 35, defaultSliderKg: 20.0 },
];

export const BRIDGE_DURATION_MS = 1900;

export function createInitialOnboardingDraft(): OnboardingDraft {
  return {
    name: "",
    breed: "",
    activeSection: "size",
    doneSections: {},
    sizeTierIdx: null,
    weightText: "",
    sliderDisplayKg: 4.5,
    selectedAllergies: [],
    customAllergies: [],
    allergyChoice: "idle",
    shownAllergies: [],
    discomfortNote: "",
    images: [],
    savedImages: null,
    changedAngles: [],
    photoConfirmed: false,
  };
}

/** 저장된 사진을 칸에 채운다. 그 사이 사용자가 바꾼 방향은 건드리지 않는다. */
export function fillSavedPhotos(draft: OnboardingDraft, savedImages: PetImage[]): OnboardingDraft {
  const isChanged = ({ angle }: PetImage) => draft.changedAngles.includes(angle);
  const images = [...savedImages.filter((image) => !isChanged(image)), ...draft.images.filter(isChanged)];
  return { ...draft, images, savedImages };
}

/** 한 방향의 사진을 넣거나 바꾼다. imageUrl이 null이면 지운다. */
export function changePhoto(draft: OnboardingDraft, angle: PetImageAngle, imageUrl: string | null): OnboardingDraft {
  return {
    ...draft,
    images: setImage(draft.images, angle, imageUrl),
    changedAngles: [...draft.changedAngles.filter((item) => item !== angle), angle],
  };
}

/** 사진 일부만 저장됐을 때. 저장된 사진은 다시 보내지 않고, 실패한 방향만 바꾼 것으로 남긴다. */
export function keepFailedPhotos(draft: OnboardingDraft, { profile, images, angles }: PhotoSaveError): OnboardingDraft {
  // 고른 원료는 이미 저장됐다. 다시 저장하기 전에 빼면 지워지게 한다.
  const shownAllergies = [...draft.shownAllergies, ...collectExcludedAllergies(draft)];
  return { ...draft, images, savedImages: profile.images, changedAngles: angles, shownAllergies };
}

export function getDisplayPetName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : "우리 아이";
}

export function resolveSizeTierIndexForKg(kg: number): number {
  if (kg < 3) return 0;
  if (kg < 6) return 1;
  if (kg < 15) return 2;
  return 3;
}

/** 빠졌거나 잘못 적은 것을 알리는 문구. 다 됐으면 null이다. */
export function sectionError(draft: OnboardingDraft, need: OnboardingNeed): string | null {
  if (need === "allergy") {
    return draft.allergyChoice === "idle" ? "피하는 재료를 고르거나 ‘딱히 없어요’, ‘잘 모르겠어요’ 중 하나를 골라 주세요." : null;
  }
  const text = draft.weightText.trim();
  if (!text) return "정확한 몸무게(kg)를 입력해 주세요.";
  return /^\d+(\.\d{1,2})?$/.test(text) && Number(text) > 0
    ? null
    : "몸무게는 0보다 큰 숫자로, 소수점 둘째 자리까지 입력해 주세요. 예: 4.25";
}

/** 바르게 적은 몸무게. 아직 안 적었거나 잘못 적었으면 null이다. */
export function weightOf(draft: OnboardingDraft): number | null {
  return sectionError(draft, "size") === null ? Number(draft.weightText) : null;
}

/** 이 항목 말고 더 채워야 하는 항목. 없으면 이 항목이 마지막이다. */
export function nextSection(draft: OnboardingDraft, need: OnboardingNeed): OnboardingNeed | undefined {
  return NEED_ORDER.find((item) => item !== need && (!draft.doneSections[item] || sectionError(draft, item) !== null));
}

export function collectExcludedAllergies(draft: OnboardingDraft): string[] {
  return [...draft.selectedAllergies, ...draft.customAllergies];
}

export function resolveAllergyStatus(draft: OnboardingDraft): AllergyStatus {
  const excluded = collectExcludedAllergies(draft);
  if (excluded.length > 0) return "has";
  if (draft.allergyChoice === "none") return "none";
  return "unknown";
}

export function getSectionSummary(draft: OnboardingDraft, need: OnboardingNeed): string {
  if (!draft.doneSections[need]) return "대기";
  if (sectionError(draft, need)) return "다시 확인해 주세요";
  if (need === "size") return `${Number(draft.weightText)}kg`;

  const excluded = collectExcludedAllergies(draft);
  const answer = draft.allergyChoice === "none" ? "딱히 없음" : "잘 모르겠어요";
  return excluded.length > 0 ? `${excluded.join(", ")} 제외` : answer;
}

/**
 * sectionError가 없는 값만 넣는다.
 * - 알레르기 상태는 보호자가 고른 답을 따른다. 저장된 원료가 지워지면 저장하기 전에 묻는다(eraseQuestion).
 * - 고른 원료는 저장된 원료에 더하고, 화면에 보여 준 것 가운데 뺀 원료만 지운다. 코드는 서버가 이름으로 찾는다.
 * - 사진은 이번에 바꾼 방향만 옮기고, 나머지는 저장된 사진을 따른다. 그 사이 다른 곳에서 올린 사진을 지우지 않는다.
 */
export function buildDogProfileFromDraft(draft: OnboardingDraft, existing: DogProfile | null): DogProfileInput {
  const excluded = collectExcludedAllergies(draft);
  const allergyStatus = resolveAllergyStatus(draft);
  const kept = (existing?.allergies ?? []).filter(
    ({ name }) => excluded.includes(name) || !draft.shownAllergies.includes(name),
  );
  const picked: PetAllergy[] = excluded
    .filter((name) => !kept.some((allergy) => allergy.name === name))
    .map((name) => ({ code: null, name }));

  const { images } = existing ? fillSavedPhotos(draft, imagesOf(existing)) : draft;

  return {
    name: draft.name.trim(),
    breed: draft.breed === UNKNOWN_BREED ? null : draft.breed,
    birthDate: existing?.birthDate ?? null,
    isBirthDateEstimated: existing?.isBirthDateEstimated ?? false,
    weightKg: Number(draft.weightText),
    neckCm: existing?.neckCm ?? null,
    chestCm: existing?.chestCm ?? null,
    backCm: existing?.backCm ?? null,
    allergyStatus,
    allergies: allergyStatus === "has" ? [...kept, ...picked] : [],
    preferences: existing?.preferences ?? { like: [], dislike: [] },
    photoUrl: imageUrlOf(images, "front"),
    images,
  };
}

function hasFinalConsonant(word: string): boolean {
  const lastChar = word.trim().at(-1);
  if (!lastChar) return false;
  const code = lastChar.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

function withTopicParticle(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "은" : "는"}`;
}

export function buildClosingCopy(draft: OnboardingDraft): OnboardingClosingCopy {
  const name = getDisplayPetName(draft.name);
  const weight = `${Number(draft.weightText)}kg`;
  const photoNote = "3D 모습은 계속 준비 중이에요. 다 되면 바로 입혀볼 수 있어요.";
  const status = resolveAllergyStatus(draft);

  if (status === "unknown") {
    return {
      headline: `${name}에겐 ${weight}에 맞는 옷부터 먼저 보여드릴게요.`,
      note: `${photoNote} 피할 재료를 아직 몰라서 간식은 ‘확인 필요’로 나올 수 있어요. 알게 되면 프로필에 적어주세요.`,
    };
  }
  const food = status === "has" ? `${withTopicParticle(collectExcludedAllergies(draft).join(", "))} 빼고` : "특별히 피할 재료 없이";
  return { headline: `${name}에겐 ${weight} 기준 옷부터 맞추고, ${food} 먼저 보여드릴게요.`, note: photoNote };
}
