import { ApiError, apiRequest } from "@/lib/apiClient";
import type { ReportDetail, ReportPage, ReportStatus } from "./types";

const URL = "/api/admin/penpal-reports";

/** 신고 목록 한 쪽. 새 신고부터 50건씩 */
export const fetchReports = (status: ReportStatus, page: number) =>
  apiRequest<ReportPage>(`${URL}?status=${status}&page=${page}`, { cache: "no-store" });

export const fetchReport = (reportId: string) => apiRequest<ReportDetail>(`${URL}/${encodeURIComponent(reportId)}`, { cache: "no-store" });

/** 신고를 처리한다. isSuspended가 true면 정지하고 false면 풀고, 없으면 정지 여부를 그대로 둔다. */
export const handleReport = (reportId: string, isSuspended?: boolean) =>
  apiRequest<ReportDetail>(`${URL}/${encodeURIComponent(reportId)}/handle`, { method: "POST", body: { isSuspended } });

/** 관리자 화면을 열지 못한 까닭 */
export type AdminFailure = "login" | "forbidden" | "missing" | "failed";

export function adminFailure(error: unknown): AdminFailure {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return "login";
  if (status === 403) return "forbidden";
  // 422는 주소의 신고 번호가 번호 모양이 아닐 때
  return status === 404 || status === 422 ? "missing" : "failed";
}
