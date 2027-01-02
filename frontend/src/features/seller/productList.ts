import { formatSellerCategoryPath } from "./categories";
import type { SellerDashboardProduct, SellerSaleStatus } from "./types";

/** 판매자가 사이즈를 확인하거나 적어야 하는 상품. AI가 아직 읽는 중이면 기다린다. */
export const needsSizeCheck = ({ sizeStatus }: Pick<SellerDashboardProduct, "sizeStatus">) => sizeStatus === "needs_check" || sizeStatus === "by_hand";

export const sizeCheckPath = (productId: string) => `/seller/products/${productId}/sizes`;

/** 재고가 없어 못 파는 상품. 재고가 남았는데 판매자가 일부러 품절로 둔 것은 할 일로 세지 않는다. */
export const needsStock = ({ saleStatus, stock }: Pick<SellerDashboardProduct, "saleStatus" | "stock">) => saleStatus === "sold_out" && stock === 0;

export type SaleStatusFilter = "all" | SellerSaleStatus;

export function toStatusFilter(value: unknown): SaleStatusFilter {
  return value === "on_sale" || value === "sold_out" || value === "pending_review" ? value : "all";
}

export function filterProducts(products: SellerDashboardProduct[], status: SaleStatusFilter, query: string): SellerDashboardProduct[] {
  const word = query.trim().toLowerCase();
  return products.filter(({ saleStatus, name, brand, categoryName, categoryDetail }) =>
    (status === "all" || saleStatus === status) &&
    [name, brand, formatSellerCategoryPath(categoryName, categoryDetail)].some((text) => text.toLowerCase().includes(word)));
}

/** "1,200"처럼 쉼표를 적어도 된다. 0~100,000의 정수가 아니면 null */
export function parseStock(text: string): number | null {
  const digits = text.replaceAll(",", "").trim();
  if (!/^\d{1,6}$/.test(digits)) return null;
  return Number(digits) <= 100_000 ? Number(digits) : null;
}
