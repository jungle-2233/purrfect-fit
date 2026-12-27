import type { AllergyStatus, DogProfile } from "@/entities/pet/types";
import type { ProductSummary } from "@/entities/product/api";
import type { products } from "./catalog";

export type Product = (typeof products)[number];
export type HomeRecommendationFeed = {
  petId: string;
  recommended: (ProductSummary & {
    reasons: string[];
    size: {
      recommendedSizeId: string;
      recommendedSizeLabel: string;
    };
  })[];
  blockedByReason: string | null;
  needsProfileMeasurements: boolean;
};
export type Search = { q?: string | string[]; category?: string | string[] };

export type DogAllergy = { allergyStatus: AllergyStatus; allergies: string[] };

/** 화면과 판정에 쓰는 강아지. 견종과 알레르기를 코드 대신 이름으로 갖는다. */
export type MemberDog = Omit<DogProfile, "allergies"> & DogAllergy;

export type IngredientRow = {
  /** 상품에 적힌 이름 그대로 */
  raw: string;
  /** 우리가 읽은 원료 이름. 못 읽은 부분이 있으면 null */
  readAs: string | null;
  mark: "none" | "has" | "check" | "unknown";
};

export type Verdict =
  | { status: "safe"; count: number }
  | { status: "has"; allergies: string[]; names: string[] }
  | { status: "check"; reason: "unreadable" | "ingredient" | "allergy"; names: string[] }
  | { status: "unknownDog" }
  | { status: "noAllergy" };

export type PetReview = {
  breed: string;
  weightKg: number;
  ageYears: number;
  option: string;
  rating: number;
  result: "good" | "ok" | "bad";
  text: string;
  date: string;
};

/** 사이즈 판정 API의 응답. 기준은 docs/data-format/verdict.md에 있다. */
type SizeVerdictStatus = "fit" | "ambiguous" | "unfit" | "unknown";
type PartVerdict = { verdict: SizeVerdictStatus; slackCm: number | null };
export type SizeVerdict = {
  sizeId: string;
  sizeLabel: string;
  verdict: SizeVerdictStatus;
  neck: PartVerdict;
  chest: PartVerdict;
  back: PartVerdict;
};
export type ProductSizeVerdict = {
  verdict: SizeVerdictStatus;
  recommendedSizeId: string | null;
  closestSizeId: string | null; // 추천이 아니다. 이유와 함께만 보여 준다
  sizes: SizeVerdict[];
};
