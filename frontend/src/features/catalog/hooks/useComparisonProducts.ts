import { useEffect, useState } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import { loadComparisonProducts } from "../ingredientComparison";

export function useComparisonProducts(item: PurchaseProduct) {
  const { productId, category } = item;
  const [loaded, setLoaded] = useState<{ productId: string; others: PurchaseProduct[] }>();

  useEffect(() => {
    const controller = new AbortController();
    loadComparisonProducts(productId, category, controller.signal)
      .catch(() => [])
      .then(others => {
        if (!controller.signal.aborted) setLoaded({ productId, others });
      });
    return () => controller.abort();
  }, [productId, category]);

  return loaded?.productId === productId ? loaded.others : [];
}
