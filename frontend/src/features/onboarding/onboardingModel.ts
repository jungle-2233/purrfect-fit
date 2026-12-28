import type { PhotoSaveError } from "@/entities/pet/api";
import { imagesOf, imageUrlOf, setImage } from "@/entities/pet/images";
import type { AllergyStatus, DogProfile, DogProfileInput, PetAllergy, PetImage, PetImageAngle } from "@/entities/pet/types";
import type { OnboardingClosingCopy, OnboardingDraft, OnboardingNeed, SizeTierOption } from "./types";

export const NEED_ORDER: OnboardingNeed[] = ["size", "allergy", "photo"];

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
    needs: [],
    activeSection: null,
    doneSections: {},
    sizeTierIdx: null,
    exactKg: null,
    sliderDisplayKg: 4.5,
    selectedAllergies: [],
    customAllergies: [],
    allergyChoice: "idle",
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

/** 사진을 건너뛰면 이번에 바꾼 것을 버리고 저장된 사진으로 되돌린다. */
export function skipPhotos(draft: OnboardingDraft): OnboardingDraft {
  return { ...draft, images: draft.savedImages ?? [], changedAngles: [], photoConfirmed: false };
}

/** 사진 일부만 저장됐을 때. 저장된 사진은 다시 보내지 않고, 실패한 방향만 바꾼 것으로 남긴다. */
export function keepFailedPhotos(draft: OnboardingDraft, { profile, images, angles }: PhotoSaveError): OnboardingDraft {
  return { ...draft, images, savedImages: profile.images, changedAngles: angles };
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

export function sortNeedsByFlow(needs: OnboardingNeed[]): OnboardingNeed[] {
  return NEED_ORDER.filter((need) => needs.includes(need));
}

export function getNeedsCtaLabel(count: number): string {
  if (count <= 0) return "다음";
  return count >= 3 ? `${count}개 설정하기` : `${count}개만 설정하기`;
}

export function getStackHeaderCopy(petName: string, count: number): string {
  if (count <= 1) return `${petName}, 이것만 알려주세요`;
  return count >= 3 ? `고르신 ${count}가지 가볍게 볼게요` : `고르신 ${count}가지만 가볍게 볼게요`;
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

  if (need === "size") {
    if (draft.exactKg !== null) return `${draft.exactKg.toFixed(1)}kg (상세 입력)`;
    if (draft.sizeTierIdx !== null) {
      const tier = SIZE_TIERS[draft.sizeTierIdx];
      return `${tier.label} (${tier.rangeLabel})`;
    }
    return "미확인 (비워둠)";
  }

  if (need === "allergy") {
    const excluded = collectExcludedAllergies(draft);
    const parts: string[] = [];
    if (excluded.length > 0) parts.push(`${excluded.join(", ")} 제외`);
    else if (draft.allergyChoice === "none") parts.push("딱히 없음");
    if (draft.discomfortNote.trim()) parts.push("메모 있음");
    return parts.length > 0 ? parts.join(" · ") : "미확인 (비워둠)";
  }

  return imageUrlOf(draft.images, "front") ? "사진 등록됨 · 3D 준비 중" : "나중에 올리기";
}

/**
 * 확정된 값만 정직하게 옮긴다.
 * - 대략 구간만 선택한 경우 weightKg는 추측하지 않고 null로 둔다.
 * - 알레르기를 건너뛴 경우 unknown을 유지한다.
 * - 고른 원료는 저장된 원료에 더한다. 코드는 서버가 이름으로 찾는다.
 * - 사진은 이번에 바꾼 방향만 옮기고, 나머지는 저장된 사진을 따른다. 그 사이 다른 곳에서 올린 사진을 지우지 않는다.
 */
export function buildDogProfileFromDraft(draft: OnboardingDraft, existing: DogProfile | null): DogProfileInput {
  const excluded = collectExcludedAllergies(draft);
  const allergyStatus = resolveAllergyStatus(draft);
  const trimmedName = draft.name.trim();

  const resolvedAllergyStatus =
    allergyStatus === "unknown" && existing ? existing.allergyStatus : allergyStatus;
  const savedAllergies = existing?.allergies ?? [];
  const picked: PetAllergy[] = excluded
    .filter((name) => !savedAllergies.some((allergy) => allergy.name === name))
    .map((name) => ({ code: null, name }));
  const resolvedAllergies = allergyStatus === "none" ? [] : [...savedAllergies, ...picked];

  const { images } = existing ? fillSavedPhotos(draft, imagesOf(existing)) : draft;

  return {
    name: trimmedName || existing?.name || "우리 아이",
    breed: existing?.breed ?? null,
    birthDate: existing?.birthDate ?? null,
    isBirthDateEstimated: existing?.isBirthDateEstimated ?? false,
    weightKg: draft.exactKg !== null ? draft.exactKg : (existing?.weightKg ?? null),
    neckCm: existing?.neckCm ?? null,
    chestCm: existing?.chestCm ?? null,
    backCm: existing?.backCm ?? null,
    allergyStatus: resolvedAllergyStatus,
    allergies: resolvedAllergies,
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
  const highlights: string[] = [];
  const unknowns: string[] = [];

  if (draft.needs.includes("size") && draft.exactKg !== null) {
    highlights.push(`${draft.exactKg.toFixed(1)}kg 기준 옷부터 맞추고`);
  } else if (draft.needs.includes("size") && draft.sizeTierIdx !== null) {
    const tier = SIZE_TIERS[draft.sizeTierIdx];
    highlights.push(`${tier.label}(${tier.rangeLabel}) 옷부터 맞추고`);
  } else {
    unknowns.push("사이즈");
  }

  const excluded = collectExcludedAllergies(draft);
  if (draft.needs.includes("allergy") && excluded.length > 0) {
    highlights.push(`${withTopicParticle(excluded.join(", "))} 빼고`);
  } else if (draft.needs.includes("allergy") && draft.allergyChoice === "none") {
    highlights.push("특별히 피할 재료 없이");
  } else {
    unknowns.push("피할 재료");
  }

  const notes: string[] = [];
  const hasPhoto = imageUrlOf(draft.images, "front") !== null;
  if (hasPhoto && draft.photoConfirmed) {
    notes.push("3D 모습은 계속 준비 중이에요. 다 되면 바로 입혀볼 수 있어요.");
  } else if (hasPhoto) {
    notes.push("올려주신 사진으로 3D 모습도 함께 준비하고 있어요.");
  }
  if (draft.discomfortNote.trim()) {
    notes.push(`남겨주신 메모(“${draft.discomfortNote.trim()}”)도 기억해둘게요.`);
  }
  if (unknowns.length > 0) {
    const joined = unknowns.length === 2 ? `${unknowns[0]}와 ${unknowns[1]}` : unknowns[0];
    notes.push(`${withTopicParticle(joined)} 나중에 채우면 그때부터 맞춰드려요.`);
  }

  const headline =
    highlights.length > 0
      ? `${name}에겐 ${highlights.join(", ")} 먼저 보여드릴게요.`
      : `준비 끝났어요. ${name} 기준으로 천천히 같이 볼게요.`;

  return {
    headline,
    note: notes.length > 0 ? notes.join(" ") : "필요하면 언제든 바꿀 수 있어요.",
  };
}
