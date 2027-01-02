"use client";

import { ReportList } from "@/components/admin/ReportList";
import type { ReportStatus } from "@/lib/adminReports";
import { fetchReports } from "../../adminApi";
import { guardianName, reportReasonText, timeText } from "../../text";

/** 개개팅 신고 목록 */
export function ReportListPage({ status, page }: { status: ReportStatus; page: number }) {
  return (
    <ReportList title="개개팅 신고" note="신고된 편지는 처리한 뒤 90일이 지나면 지워져요." url="/admin/penpal-reports" status={status} page={page} fetchReports={fetchReports}
      toRow={({ reportId, createdAt, reason, detail, reportedDogName, reportCount, isSuspended }, now) => ({
        reportId, detail, reportCount, isSuspended, time: timeText(createdAt, now), reason: reportReasonText(reason), name: guardianName(reportedDogName),
      })} />
  );
}
