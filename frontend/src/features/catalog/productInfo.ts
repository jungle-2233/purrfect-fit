import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import { hasExampleIngredients } from "@/entities/product/exampleIngredients";
import type { SnackVerdicts } from "@/entities/product/snackVerdict";
import type { MemberDog } from "./types";

/** 예시 원료로 판정한 결과가 있는지. 원료를 비교하지 않은 것(알레르기가 없거나 모르는 아이, 원료가 없는 상품)은 세지 않는다. */
export const usedExampleIngredients = (verdicts: SnackVerdicts, dog: MemberDog | null) =>
  dog?.allergyStatus === "has" && Object.entries(verdicts).some(([id, verdict]) =>
    hasExampleIngredients(id) && verdict !== "failed" && verdict.reason !== "pet_allergy_unknown" && verdict.ingredients.length > 0);

const sample = (productId: string) => SAMPLE_CATALOG.find(product => product.productId === productId);

export const reviewSummary = (productId: string) => sample(productId)?.review.summary ?? null;
export const mainIngredients = (productId: string) => sample(productId)?.ingredients ?? [];
