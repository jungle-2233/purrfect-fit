import { useEffect, useState } from "react";
import { getProduct, productImage, purchaseProduct, type PurchaseProduct } from "@/entities/product/api";
import { clothingDetail } from "./clothingDetail";

type Detail = ReturnType<typeof clothingDetail> & { name: string; imageUrl: string; item: PurchaseProduct };

export function useClothingDetail(id: string) {
  const [result, setResult] = useState<Detail | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getProduct(id, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setResult({ ...clothingDetail(data), name: data.name, imageUrl: productImage(data), item: purchaseProduct(data) });
    }).catch(() => {
      if (!controller.signal.aborted) setResult("failed");
    });
    return () => controller.abort();
  }, [id, attempt]);
  return { result, retry() {
    setResult("loading");
    setAttempt(n => n + 1);
  } };
}
