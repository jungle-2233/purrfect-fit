"use client";

import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import type { PurchaseProduct } from "@/entities/product/api";

type Parts = {
  /** 옵션을 고르고 장바구니에 담는 칸 */
  Options: ComponentType<{ item: PurchaseProduct; initialSizeId?: string | null }>;
  /** 먹는 상품의 알레르기 판정 */
  SnackVerdict: ComponentType<{ item: PurchaseProduct }>;
};

const PartsContext = createContext<Parts | null>(null);

/** 기능끼리는 서로 가져다 쓸 수 없어, 상품 상세의 칸을 페이지에서 받아 상품 창에 넣는다. */
export function ProductDialogParts({ children, ...parts }: Parts & { children: ReactNode }) {
  return <PartsContext value={parts}>{children}</PartsContext>;
}

export function useProductDialogParts() {
  const parts = useContext(PartsContext);
  if (!parts) throw new Error("ProductDialogParts가 필요합니다.");
  return parts;
}
