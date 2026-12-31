import { useEffect, useState } from "react";
import { adminFailure, fetchReport, handleReport, type AdminFailure } from "../adminApi";
import type { ReportDetail } from "../types";

/** 신고 한 건을 불러오고 처리한다. 처리에 실패하면 보던 내용은 두고 error에 안내를 적는다. */
export function useReportDetail(reportId: string) {
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let isActive = true;
    fetchReport(reportId).then(
      (next) => isActive && setReport(next),
      (cause: unknown) => {
        console.error("신고를 불러오지 못했어요.", cause);
        if (isActive) setFailure(adminFailure(cause));
      },
    );
    return () => {
      isActive = false;
    };
  }, [reportId, tries]);

  function retry() {
    setFailure(null);
    setTries((count) => count + 1);
  }

  async function handle(isSuspended?: boolean) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      setReport(await handleReport(reportId, isSuspended));
    } catch (cause) {
      console.error("신고를 처리하지 못했어요.", cause);
      const kind = adminFailure(cause);
      if (kind === "failed") setError("처리하지 못했어요. 한 번 더 눌러 주세요.");
      else setFailure(kind);
    } finally {
      setIsBusy(false);
    }
  }

  return { report, failure, retry, error, isBusy, handle };
}
