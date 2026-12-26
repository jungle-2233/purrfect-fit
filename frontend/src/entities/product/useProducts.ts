"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { getProduct, purchaseProduct, type PurchaseProduct } from "./api";

export async function fetchProducts(ids: string[], signal?: AbortSignal) {
  const items = await Promise.all([...new Set(ids)].map(async id => {
    try {
      return purchaseProduct(await getProduct(id, signal));
    } catch (error) {
      if (error instanceof ApiError && [404, 422].includes(error.status)) return null;
      throw error;
    }
  }));
  return items.filter(item => item !== null);
}

// 장바구니와 찜의 상품은 현재 목록 페이지와 무관하게 조회한다.
export function useProducts(ids: string[]) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const [state, setState] = useState<{ key: string; products: PurchaseProduct[]; error?: string }>();
  useEffect(() => {
    if (key === "[]") return;
    const controller = new AbortController();
    fetchProducts(JSON.parse(key), controller.signal).then(products => {
      if (!controller.signal.aborted) setState({ key, products });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, products: [], error: "상품 정보를 불러오지 못했어요. 새로고침해 주세요." });
    });
    return () => controller.abort();
  }, [key]);
  const current = state?.key === key ? state : undefined;
  return { products: current?.products ?? [], ready: key === "[]" || !!current, error: current?.error };
}
