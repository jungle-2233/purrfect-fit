import { useEffect, useState } from "react";
import { adminFailure, fetchReports, type AdminFailure } from "../adminApi";
import type { ReportPage, ReportStatus } from "../types";

/** 신고 목록 한 쪽 */
export function useReports(status: ReportStatus, page: number) {
  const [reports, setReports] = useState<ReportPage | null>(null);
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
  }, [status, page, tries]);

  function retry() {
    setFailure(null);
    setTries((count) => count + 1);
  }

  return { reports, failure, retry };
}
