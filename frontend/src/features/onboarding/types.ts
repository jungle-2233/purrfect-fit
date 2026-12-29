import type { PetImage, PetImageAngle } from "@/entities/pet/types";

export type OnboardingScreen = "photo-first" | "name" | "bridge" | "stack" | "done";

export type OnboardingNeed = "size" | "allergy";

export type OnboardingAllergyChoice = "idle" | "picked" | "none" | "unknown";

export type SizeTierKey = "xs" | "s" | "m" | "l";

export interface SizeTierOption {
  key: SizeTierKey;
  label: string;
  rangeLabel: string;
  minKg: number;
  maxKg: number;
  defaultSliderKg: number;
}

export interface OnboardingDraft {
  name: string;
  /** 견종 코드 또는 UNKNOWN_BREED. 아직 안 골랐으면 빈 글자 */
  breed: string;
  activeSection: OnboardingNeed;
  doneSections: Partial<Record<OnboardingNeed, boolean>>;
  sizeTierIdx: number | null;
  /** 입력 중인 몸무게 글자 그대로. 구간만 고르면 비어 있다. */
  weightText: string;
  sliderDisplayKg: number;
  selectedAllergies: string[];
  customAllergies: string[];
  allergyChoice: OnboardingAllergyChoice;
  /** 저장된 원료 가운데 화면에 보여 준 이름. 여기 있는데 골라 두지 않았으면 보호자가 뺀 것이다. */
  shownAllergies: string[];
  discomfortNote: string;
  /** 사진 칸에 보이는 사진 */
  images: PetImage[];
  /** 전에 저장한 사진. 아직 불러오지 못했으면 null */
  savedImages: PetImage[] | null;
  /** 사용자가 넣거나 바꾸거나 지운 방향 */
  changedAngles: PetImageAngle[];
  /** 사진 화면에서 [이 사진으로 할게요]를 누른 뒤 true */
  photoConfirmed: boolean;
}

export interface OnboardingClosingCopy {
  headline: string;
  note: string;
}
