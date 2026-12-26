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
