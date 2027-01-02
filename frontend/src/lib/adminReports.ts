import { ApiError, apiRequest } from "@/lib/apiClient";

/** received는 확인 전, handled는 처리함 */
export type ReportStatus = "received" | "handled";

export type ReportPage<Row> = { items: Row[]; page: number; hasMore: boolean };

/** 관리자가 신고를 읽고 처리하는 API. 개개팅과 산책 모임이 주소만 다르고 같은 모양이다. */
export function reportApi<Row, Detail>(url: string) {
  const one = (reportId: string) => `${url}/${encodeURIComponent(reportId)}`;
  return {
    /** 신고 목록 한 쪽. 새 신고부터 50건씩 */
    fetchReports: (status: ReportStatus, page: number) => apiRequest<ReportPage<Row>>(`${url}?status=${status}&page=${page}`, { cache: "no-store" }),
    fetchReport: (reportId: string) => apiRequest<Detail>(one(reportId), { cache: "no-store" }),
    handleReport: (reportId: string, body?: unknown) => apiRequest<Detail>(`${one(reportId)}/handle`, { method: "POST", body }),
  };
}

/** 관리자 화면을 열지 못한 까닭 */
export type AdminFailure = "login" | "forbidden" | "missing" | "failed";

export function adminFailure(error: unknown): AdminFailure {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return "login";
  if (status === 403) return "forbidden";
  // 422는 주소의 신고 번호가 번호 모양이 아닐 때
  return status === 404 || status === 422 ? "missing" : "failed";
}
