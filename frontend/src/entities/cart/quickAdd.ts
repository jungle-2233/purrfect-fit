import type { ProductDetail } from "../product/api";

export class QuickOptionError extends Error {}

// 기존 카드의 옵션명은 조회에만 쓰고, 장바구니에는 서버가 준 옵션 ID를 전달한다.
export function resolveQuickOption(
  product: Pick<ProductDetail, "isSoldOut" | "options">,
  name: string,
) {
  if (product.isSoldOut || !product.options.some(option => option.stock > 0)) {
    throw new QuickOptionError("현재 품절된 상품이에요.");
  }
  const matches = product.options.filter(option => option.name === name);
  if (matches.length !== 1) {
    throw new QuickOptionError("구매할 옵션을 다시 선택해 주세요.");
  }
  if (matches[0].stock < 1) {
    throw new QuickOptionError("선택한 옵션이 품절됐어요.");
  }
  return matches[0];
}
