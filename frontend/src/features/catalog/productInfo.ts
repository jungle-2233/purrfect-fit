import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import type { MemberDog, SnackVerdicts } from "./types";

// shortcut: API로는 예시 원료인지 알 수 없어 상품 ID를 임시로 적어 둔다. DB의 원료를 실제 원료로 바꾼 상품은 여기에서 지운다.
const EXAMPLE_INGREDIENT_IDS = new Set([
  "196f2992-c674-406e-88fe-27974e82c5f3", // 와이즈테일
  "a746bfb2-9bdb-4675-af52-ba24578683e7", // 뽀시래기
  "9a2c2ed3-1763-4c66-8560-1b4aca85c5db", // 조공
]);
export const hasExampleIngredients = (productId: string) => EXAMPLE_INGREDIENT_IDS.has(productId);

/** 예시 원료로 판정한 결과가 있는지. 원료를 비교하지 않은 것(알레르기가 없거나 모르는 아이, 원료가 없는 상품)은 세지 않는다. */
export const usedExampleIngredients = (verdicts: SnackVerdicts, dog: MemberDog | null) =>
  dog?.allergyStatus === "has" && Object.entries(verdicts).some(([id, verdict]) =>
    hasExampleIngredients(id) && verdict !== "failed" && verdict.reason !== "pet_allergy_unknown" && verdict.ingredients.length > 0);

const sample = (productId: string) => SAMPLE_CATALOG.find(product => product.productId === productId);

export const reviewSummary = (productId: string) => sample(productId)?.review.summary ?? null;
export const mainIngredients = (productId: string) => sample(productId)?.ingredients ?? [];
