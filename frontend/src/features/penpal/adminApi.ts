import { reportApi } from "@/lib/adminReports";
import type { ReportDetail, ReportSummary } from "./types";

const api = reportApi<ReportSummary, ReportDetail>("/api/admin/penpal-reports");

export const { fetchReports, fetchReport } = api;

/** 신고를 처리한다. isSuspended가 true면 정지하고 false면 풀고, 없으면 정지 여부를 그대로 둔다. */
export const handleReport = (reportId: string, isSuspended?: boolean) => api.handleReport(reportId, { isSuspended });
