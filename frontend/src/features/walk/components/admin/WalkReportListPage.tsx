"use client";

import { ReportList } from "@/components/admin/ReportList";
import type { ReportStatus } from "@/lib/adminReports";
import { fetchReports } from "../../adminApi";
import { dayText, reportReasonText, timeText } from "../../text";

/** 산책 모임 신고 목록 */
export function WalkReportListPage({ status, page }: { status: ReportStatus; page: number }) {
  return (
    <ReportList title="산책 모임 신고" note="처리한 뒤 90일이 지나면 지워져요." url="/admin/walk-reports" status={status} page={page} fetchReports={fetchReports}
      toRow={({ reportId, createdAt, reason, detail, reportedDogName, reportCount }) => ({
        reportId, detail, reportCount, time: `${dayText(createdAt)} ${timeText(createdAt)}`, reason: reportReasonText(reason), name: `${reportedDogName} 보호자`,
      })} />
  );
}
