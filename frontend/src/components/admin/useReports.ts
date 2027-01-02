import { useEffect, useState } from "react";
import { adminFailure, type AdminFailure, type ReportPage, type ReportStatus } from "@/lib/adminReports";

/** 신고 목록 한 쪽. fetchReports는 그릴 때마다 새로 만들지 않은 함수여야 한다. */
export function useReports<Row>(fetchReports: (status: ReportStatus, page: number) => Promise<ReportPage<Row>>, status: ReportStatus, page: number) {
  const [reports, setReports] = useState<ReportPage<Row> | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let isActive = true;
    fetchReports(status, page).then(
      (next) => isActive && setReports(next),
      (cause: unknown) => {
        console.error("신고 목록을 불러오지 못했어요.", cause);
        if (isActive) setFailure(adminFailure(cause));
      },
    );
    return () => {
      isActive = false;
    };
  }, [fetchReports, status, page, tries]);

  function retry() {
    setFailure(null);
    setTries((count) => count + 1);
  }

  return { reports, failure, retry };
}
