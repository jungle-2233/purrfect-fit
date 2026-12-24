import type { AllergyStatus } from "@/entities/pet/types";

export type Snack = {
  id: string;
  name: string;
  brand: string;
  price: number;
  volume: string;
  imageUrl: string | null;
  /** 상품에 적힌 원료 글자 그대로. 적혀 있지 않으면 null */
  rawIngredients: string | null;
};

export type DogAllergy = { allergyStatus: AllergyStatus; allergies: string[] };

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
