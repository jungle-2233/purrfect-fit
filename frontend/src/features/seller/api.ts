import { fetchCurrentUser } from "@/entities/session/authApi";
import { ApiError, apiRequest } from "@/lib/apiClient";
import type { SellerDashboardData } from "./types";

export type SellerAccessState = "authorized" | "hospitalWaiting" | "unauthenticated" | "buyer" | "noStore" | "error";

export async function fetchSellerAccess(): Promise<{ state: SellerAccessState; storeName?: string }> {
  try {
    const { storeName, isHospitalWaiting } = await apiRequest<{ storeName: string; isHospitalWaiting: boolean }>("/api/seller/access", { cache: "no-store" });
    return { state: isHospitalWaiting ? "hospitalWaiting" : "authorized", storeName };
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      if (err.status === 401) return { state: "unauthenticated" };
      if (err.status === 403) {
        const user = await fetchCurrentUser().catch(() => null);
        if (user) return { state: user.accountType === "seller" ? "noStore" : "buyer" };
      }
    }
    return { state: "error" };
  }
}

/** 상품을 파는 쇼핑몰로 입점한다. */
export function openShop(name: string): Promise<void> {
  return apiRequest("/api/seller/store", { method: "POST", body: { name } });
}

export async function fetchSellerDashboard(): Promise<SellerDashboardData> {
  try {
    return await apiRequest<SellerDashboardData>("/api/seller/dashboard", {
      cache: "no-store",
    });
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    throw new Error("판매자센터 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}
