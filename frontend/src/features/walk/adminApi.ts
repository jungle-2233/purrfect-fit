import { reportApi } from "@/lib/adminReports";
import type { WalkReportDetail, WalkReportSummary } from "./types";

export const { fetchReports, fetchReport, handleReport } = reportApi<WalkReportSummary, WalkReportDetail>("/api/admin/walk-reports");
