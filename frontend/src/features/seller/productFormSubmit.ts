import { createSellerProduct, updateSellerProduct } from "./api";
import { buildProductPayload, hydrateProductDetail } from "./productFormHelpers";
import type { SellerProductAction, SellerProductDetail } from "./types";
import { validateProductForPublish } from "./validation";

export type ProductSubmitResult =
  | { ok: true; saved: SellerProductDetail; message: string }
  | {
      ok: false;
      fieldErrors: Record<string, string>;
      summaryErrors: string[];
      actionError: string | null;
    };

export async function validateAndSubmitProduct(
  detail: SellerProductDetail,
  action: SellerProductAction,
): Promise<ProductSubmitResult> {
  if (action === "publish") {
    const validation = validateProductForPublish(detail);
    if (!validation.valid) {
      return {
        ok: false,
        fieldErrors: validation.fieldErrors,
        summaryErrors: validation.summaryErrors,
        actionError: null,
      };
    }
  } else {
    const draftErrors: Record<string, string> = {};
    if (!detail.name.trim()) draftErrors.name = "임시저장을 위해 상품명을 입력해 주세요.";
    if (!detail.brand.trim()) draftErrors.brand = "임시저장을 위해 브랜드명을 입력해 주세요.";
    if (Object.keys(draftErrors).length > 0) {
      return {
        ok: false,
        fieldErrors: draftErrors,
        summaryErrors: Object.values(draftErrors),
        actionError: null,
      };
    }
  }

  try {
    const payload = buildProductPayload(detail, action);
    const saved = detail.productId
      ? await updateSellerProduct(detail.productId, payload)
      : await createSellerProduct(payload);

    return {
      ok: true,
      saved: hydrateProductDetail(saved),
      message:
        action === "publish"
          ? `검수 승인 및 공식 스펙(v${saved.publishedSpecVersion}) 반영을 완료했어요.`
          : "상품 초안을 임시저장했어요. (공식 스펙에는 아직 반영되지 않았습니다)",
    };
  } catch (err: unknown) {
    return {
      ok: false,
      fieldErrors: {},
      summaryErrors: [],
      actionError: err instanceof Error ? err.message : "상품 저장 중 오류가 발생했어요.",
    };
  }
}
