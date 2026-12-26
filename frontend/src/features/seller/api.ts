import { ApiError, apiRequest } from "@/lib/apiClient";
import type { SellerDashboardData } from "./types";

export type SellerAccessState = "authorized" | "unauthenticated" | "forbidden" | "error";

export async function fetchSellerAccess(): Promise<SellerAccessState> {
  try {
    await apiRequest<unknown>("/api/seller/access", { cache: "no-store" });
    return "authorized";
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      if (err.status === 401) return "unauthenticated";
      if (err.status === 403) return "forbidden";
    }
    return "error";
  }
}

export function fetchSellerDashboard(): Promise<SellerDashboardData> {
  return apiRequest<SellerDashboardData>("/api/seller/dashboard", {
    cache: "no-store",
  });
}
