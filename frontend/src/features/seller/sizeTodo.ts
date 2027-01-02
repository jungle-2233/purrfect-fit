import type { SellerDashboardProduct } from "./types";

/** 판매자가 사이즈를 확인하거나 적어야 하는 상품. AI가 아직 읽는 중이면 기다린다. */
export const needsSizeCheck = ({ sizeStatus }: Pick<SellerDashboardProduct, "sizeStatus">) => sizeStatus === "needs_check" || sizeStatus === "by_hand";

export const sizeCheckPath = (productId: string) => `/seller/products/${productId}/sizes`;
