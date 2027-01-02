"use client";

import { AdminFailureCard } from "@/components/admin/AdminFailureCard";
import { Pill } from "@/components/admin/Pill";
import { CARD, Fact, ReportHead } from "@/components/admin/ReportParts";
import { useReportDetail } from "@/components/admin/useReportDetail";
import { useConfirm } from "@/components/useConfirm";
import { fetchReport, handleReport } from "../../adminApi";
import { guardianName, reportReasonText, timeText } from "../../text";
import type { ReportDetail } from "../../types";

const LIST = "/admin/penpal-reports";
const BUTTON = "min-h-12 rounded-xl px-4 text-sm font-bold transition disabled:opacity-60";
const DANGER = `${BUTTON} bg-danger text-white hover:opacity-90`;
const PLAIN = `${BUTTON} border border-surface-border bg-white text-brand hover:border-brand`;

/** 신고 한 건: 주고받은 편지를 읽고, 이용을 정지하거나 정지 없이 처리한다. */
export function ReportDetailPage({ reportId }: { reportId: string }) {
  const { report, failure, retry, error, isBusy, handle: run } = useReportDetail(fetchReport, reportId);
  const { confirm, dialog } = useConfirm();
  const handle = (isSuspended?: boolean) => run(() => handleReport(reportId, isSuspended));

  if (failure) return <AdminFailureCard failure={failure} path={`${LIST}/${reportId}`} listPath={LIST} onRetry={retry} />;
  if (!report) return <p role="status" className="m-auto text-sm text-foreground-muted">신고를 불러오는 중이에요.</p>;

  const { status, isSuspended, reportCount, createdAt, handledAt } = report;
  const now = new Date();
  const isHandled = status === "handled";
  const reported = guardianName(report.reportedDogName);

  async function suspend() {
    const isOk = await confirm(`${reported}의 이용을 정지할까요?`, "정지하기", {
      detail: "새 펜팔을 시작할 수 없게 돼요. 하던 펜팔은 이어 갈 수 있어요. 정지는 나중에 풀 수 있어요.",
      icon: "!",
      isDanger: true,
    });
    if (isOk) await handle(true);
  }

  return (
    <>
      <ReportHead listUrl={LIST} reason={reportReasonText(report.reason)} detail={report.detail} isHandled={isHandled} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Letters report={report} now={now} />
        <div className="grid gap-4">
          <section className={CARD}>
            <h2 className="text-xs text-foreground-muted">신고당한 분</h2>
            <p className="mb-3 font-bold wrap-anywhere">{reported}</p>
            <dl className="grid gap-2 text-sm">
              <Fact label="신고당한 횟수">{reportCount}번</Fact>
              <Fact label="개개팅 이용">{isSuspended ? <Pill tone="warn">정지 중</Pill> : "정지 안 됨"}</Fact>
              <Fact label="신고한 때">{timeText(createdAt, now)}</Fact>
              {handledAt && <Fact label="처리한 때">{timeText(handledAt, now)}</Fact>}
            </dl>
          </section>
          <div className="grid gap-2">
            {!isSuspended && <button type="button" disabled={isBusy} onClick={() => void suspend()} className={DANGER}>{isHandled ? "이용 정지" : "이용 정지하고 처리"}</button>}
            {!isHandled && <button type="button" disabled={isBusy} onClick={() => void handle()} className={PLAIN}>{isSuspended ? "정지 그대로 두고 처리" : "정지 없이 처리"}</button>}
            {isHandled && isSuspended && (
              <>
                <button type="button" disabled={isBusy} onClick={() => void handle(false)} className={PLAIN}>정지 풀기</button>
                <p className="text-xs text-foreground-muted">정지를 풀면 본인이 참여를 다시 켜야 해요.</p>
              </>
            )}
            <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
          </div>
        </div>
      </div>
      {dialog}
    </>
  );
}

function Letters({ report: { letters, reportedDogName, reporterDogName }, now }: { report: ReportDetail; now: Date }) {
  return (
    <section className={CARD}>
      <h2 className="mb-4 font-bold">신고된 편지 {letters.length}통</h2>
      <ol className="grid gap-4">
        {letters.map(({ letterId, isReported, body, createdAt }) => (
          <li key={letterId}>
            <p className={`mb-1 text-xs wrap-anywhere ${isReported ? "font-bold text-danger" : "text-foreground-muted"}`}>
              {guardianName(isReported ? reportedDogName : reporterDogName)} · {isReported ? "신고당한 분" : "신고한 분"} · {timeText(createdAt, now)}
            </p>
            <p className={`rounded-xl px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap wrap-anywhere ${isReported ? "bg-danger-soft" : "border border-surface-border bg-surface"}`}>{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
