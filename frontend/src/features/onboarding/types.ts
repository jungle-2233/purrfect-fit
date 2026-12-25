import type { PetImage, PetImageAngle } from "@/entities/pet/types";

export type OnboardingScreen = "photo-first" | "name" | "bridge" | "needs" | "stack" | "done";

export type OnboardingNeed = "size" | "allergy" | "photo";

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
  needs: OnboardingNeed[];
  activeSection: OnboardingNeed | null;
  doneSections: Partial<Record<OnboardingNeed, boolean>>;
  sizeTierIdx: number | null;
  exactKg: number | null;
  sliderDisplayKg: number;
  selectedAllergies: string[];
  customAllergies: string[];
  allergyChoice: OnboardingAllergyChoice;
  discomfortNote: string;
  /** 사진 칸에 보이는 사진 */
  images: PetImage[];
  /** 전에 저장한 사진. 아직 불러오지 못했으면 null */
  savedImages: PetImage[] | null;
  /** 사용자가 넣거나 바꾸거나 지운 방향 */
  changedAngles: PetImageAngle[];
  /** Q1 사진 확인([이 사진으로 할게요]) 또는 Q4 사진 등록 후 true. 백그라운드 3D 생성 트리거 기준. */
  photoConfirmed: boolean;
}

export interface OnboardingClosingCopy {
  headline: string;
  note: string;
}
