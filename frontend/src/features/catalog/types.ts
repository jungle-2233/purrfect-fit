import type { AllergyStatus, DogProfile } from "@/entities/pet/types";
import type { products } from "./catalog";

export type Product = (typeof products)[number];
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

/** 서버에 저장된 상품 후기 하나. 견종·몸무게·사이즈는 후기를 쓸 때의 값이다. */
export type ProductReview = {
  reviewId: string;
  petId: string | null;
  source: string; // example이면 화면에 "예시 데이터"로 표시한다
  createdAt: string;
  rating: number | null;
  content: string | null;
  answers: Record<string, string> | null; // 속성 이름과 답 코드. 예: { size: "just_right" }
  breed: string | null; // 공통코드 BREED
  weightKg: number | null;
  sizeLabel: string | null;
};

export type ProductReviews = { totalCount: number; ratingAverage: number | null; reviews: ProductReview[] };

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
