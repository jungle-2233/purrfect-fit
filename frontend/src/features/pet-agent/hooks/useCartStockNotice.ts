import { useEffect, useRef, useState } from "react";
import { useCart } from "@/entities/cart/useCart";
import { fetchProducts } from "@/entities/product/useProducts";
import { checkCartStock, type SoldOutCartOption } from "../cartStock";

function readHistory(key: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function useCartStockNotice(owner: string) {
  const { lines, ready } = useCart();
  const storageKey = `pawfit-stock-notices:${owner}`;
  const history = useRef<string[] | null>(null);
  const [notice, setNotice] = useState<{ soldOut: SoldOutCartOption[]; shortages: string[] }>();

  useEffect(() => {
    if (!ready) return;
    let request: AbortController | undefined;

    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const ids = new Set(lines.map(line => line.productId));
      const lookups = await Promise.allSettled([...ids].map(id => fetchProducts([id], controller.signal)));
      if (controller.signal.aborted) return;

      const products = lookups.flatMap(lookup => lookup.status === "fulfilled" ? lookup.value : []);
      const remembered = history.current ?? readHistory(storageKey);
      const result = checkCartStock(lines, products, remembered);
      history.current = result.history;
      if (JSON.stringify(remembered) !== JSON.stringify(result.history)) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(result.history));
        } catch {
          // 저장이 제한된 브라우저에서는 현재 화면에서만 알림 이력을 유지한다.
        }
      }
      setNotice(previous => {
        const visible = new Set([...(previous?.soldOut ?? []), ...result.newAlerts].map(item => item.key));
        return { soldOut: result.soldOut.filter(item => visible.has(item.key)), shortages: result.shortages };
      });
    }

    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request?.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [lines, ready, storageKey]);

  return ready && lines.length ? notice : undefined;
}
