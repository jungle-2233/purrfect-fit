import { useEffect, useState } from "react";
import { fetchSellerDashboard } from "../api";
import type { SellerDashboardData } from "../types";

/** 판매자 홈과 상품 목록이 함께 쓰는 정보. 다시 불러오는 동안에는 전에 받은 것을 보여 준다. */
export function useSellerDashboard() {
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetchSellerDashboard()
      .then((nextData) => {
        if (!active) return;
        setData(nextData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "판매자센터 데이터를 불러오지 못했어요.");
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  return { data, error, reload: () => { setError(null); setReloadKey((prev) => prev + 1); } };
}
