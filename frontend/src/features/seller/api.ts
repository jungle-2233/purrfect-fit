import type {
  DecideSellerInspectionPayload,
  ReplySellerReviewPayload,
  ResolveSellerQnaPayload,
  ResolveSellerQnaResponse,
  SellerDashboardData,
  SellerInspectionItem,
  SellerInspectionsResponse,
  SellerOrder,
  SellerOrderStatus,
  SellerOrdersResponse,
  SellerProductDetail,
  SellerProductPayload,
  SellerQnaData,
  SellerReviewItem,
  SellerReviewsResponse,
  ShipSellerOrderPayload,
} from "./types";

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");

function extractFastApiDetail(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail.trim();
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (item && typeof item === "object" ? (item as { msg?: unknown }).msg : null))
      .filter((msg): msg is string => typeof msg === "string" && msg.trim().length > 0);
    if (messages.length > 0) {
      return messages.join(", ");
    }
  }
  return null;
}

async function requestSellerApi<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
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
      if (detail) {
        errorMessage = detail;
      }
    } catch {
      // 응답 본문이 JSON이 아니면 기본 안내 메시지를 유지한다.
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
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
  return requestSellerApi<SellerDashboardData>("/api/seller/dashboard");
}

export async function fetchSellerProduct(productId: string): Promise<SellerProductDetail> {
  return requestSellerApi<SellerProductDetail>(`/api/seller/products/${encodeURIComponent(productId)}`);
}

export async function createSellerProduct(payload: SellerProductPayload): Promise<SellerProductDetail> {
  return requestSellerApi<SellerProductDetail>("/api/seller/products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateSellerProduct(
  productId: string,
  payload: SellerProductPayload,
): Promise<SellerProductDetail> {
  return requestSellerApi<SellerProductDetail>(`/api/seller/products/${encodeURIComponent(productId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function triggerAiExtract(productId: string): Promise<SellerProductDetail> {
  return requestSellerApi<SellerProductDetail>(
    `/api/seller/products/${encodeURIComponent(productId)}/ai-extract`,
    { method: "POST" },
  );
}

export async function fetchSellerOrders(params?: {
  status?: SellerOrderStatus | "all";
  q?: string;
}): Promise<SellerOrdersResponse> {
  const search = new URLSearchParams();
  if (params?.status && params.status !== "all") {
    search.set("status", params.status);
  }
  if (params?.q?.trim()) {
    search.set("q", params.q.trim());
  }
  const query = search.toString();
  return requestSellerApi<SellerOrdersResponse>(`/api/seller/orders${query ? `?${query}` : ""}`);
}

export async function confirmSellerOrder(orderId: string): Promise<SellerOrder> {
  return requestSellerApi<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/confirm`, {
    method: "POST",
  });
}

export async function shipSellerOrder(
  orderId: string,
  payload: ShipSellerOrderPayload,
): Promise<SellerOrder> {
  return requestSellerApi<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/ship`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deliverSellerOrder(orderId: string): Promise<SellerOrder> {
  return requestSellerApi<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/deliver`, {
    method: "POST",
  });
}

export async function fetchSellerQna(): Promise<SellerQnaData> {
  return requestSellerApi<SellerQnaData>("/api/seller/qna");
}

export async function resolveSellerQna(
  inquiryId: string,
  payload: ResolveSellerQnaPayload,
): Promise<ResolveSellerQnaResponse> {
  return requestSellerApi<ResolveSellerQnaResponse>(
    `/api/seller/qna/${encodeURIComponent(inquiryId)}/resolve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function fetchSellerInspections(): Promise<SellerInspectionsResponse> {
  return requestSellerApi<SellerInspectionsResponse>("/api/seller/inspections");
}

export async function decideSellerInspection(
  inspectionId: string,
  payload: DecideSellerInspectionPayload,
): Promise<SellerInspectionItem> {
  return requestSellerApi<SellerInspectionItem>(
    `/api/seller/inspections/${encodeURIComponent(inspectionId)}/decide`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function fetchSellerReviews(): Promise<SellerReviewsResponse> {
  return requestSellerApi<SellerReviewsResponse>("/api/seller/reviews");
}

export async function replySellerReview(
  reviewId: string,
  payload: ReplySellerReviewPayload,
): Promise<SellerReviewItem> {
  return requestSellerApi<SellerReviewItem>(
    `/api/seller/reviews/${encodeURIComponent(reviewId)}/reply`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
