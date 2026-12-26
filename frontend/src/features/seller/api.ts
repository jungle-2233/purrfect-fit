import type { SellerDashboardData } from "./types";

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");

function extractFastApiDetail(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  return null;
}

export type SellerAccessState = "authorized" | "unauthenticated" | "forbidden" | "error";

export async function fetchSellerAccess(): Promise<SellerAccessState> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/seller/access`, {
      credentials: "include",
      cache: "no-store",
    });
    if (response.ok) return "authorized";
    if (response.status === 401) return "unauthenticated";
    if (response.status === 403) return "forbidden";
    return "error";
  } catch {
    return "error";
  }
}

export async function fetchSellerDashboard(): Promise<SellerDashboardData> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/seller/dashboard`, {
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new Error("판매자센터 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }

  if (!response.ok) {
    let errorMessage = `요청을 처리하지 못했어요. (오류 코드 ${response.status})`;
    try {
      const payload: unknown = await response.json();
      const detail = extractFastApiDetail(payload);
      if (detail) errorMessage = detail;
    } catch {
      // 응답 본문이 JSON이 아니면 기본 안내 메시지를 유지한다.
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as SellerDashboardData;
}
