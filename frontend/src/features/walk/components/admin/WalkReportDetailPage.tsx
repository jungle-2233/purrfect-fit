"use client";

import { AdminFailureCard } from "@/components/admin/AdminFailureCard";
import { CARD, Fact, ReportHead } from "@/components/admin/ReportParts";
import { useReportDetail } from "@/components/admin/useReportDetail";
import { fetchReport, handleReport } from "../../adminApi";
import { BITES, dayText, GREETINGS, labelOf, MEETING_SPOTS, reportReasonText, timeText } from "../../text";

const LIST = "/admin/walk-reports";

const when = (iso: string) => `${dayText(iso)} ${timeText(iso)}`;

/** 신고 한 건: 신고할 때의 모임과 공지, 신고당한 강아지의 성향을 읽고 처리한다. */
export function WalkReportDetailPage({ reportId }: { reportId: string }) {
  const { report, failure, retry, error, isBusy, handle } = useReportDetail(fetchReport, reportId);

  if (failure) return <AdminFailureCard failure={failure} path={`${LIST}/${reportId}`} listPath={LIST} onRetry={retry} />;
  if (!report) return <p role="status" className="m-auto text-sm text-foreground-muted">신고를 불러오는 중이에요.</p>;

  const { notices, isReportedHost, walkGreeting, walkBite, handledAt } = report;
  return (
    <>
      <ReportHead listUrl={LIST} reason={reportReasonText(report.reason)} detail={report.detail} isHandled={report.status === "handled"} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className={CARD}>
          <h2 className="mb-3 font-bold">신고된 모임</h2>
          <dl className="grid gap-2 text-sm">
            <Fact label="시작">{when(report.startsAt)}</Fact>
            <Fact label="만남 위치">서울숲 {labelOf(MEETING_SPOTS, report.meetingSpot)}</Fact>
          </dl>
          <h3 className="mt-5 mb-3 text-sm font-bold">모임장 공지 {notices.length}개{isReportedHost && notices.length > 0 && <span className="text-danger"> · 신고당한 분이 씀</span>}</h3>
          <ol className="grid gap-3">
            {notices.map(({ body, createdAt }, index) => (
              <li key={index}>
                <p className="mb-1 text-xs text-foreground-muted">{when(createdAt)}</p>
                <p className={`rounded-xl px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap wrap-anywhere ${isReportedHost ? "bg-danger-soft" : "border border-surface-border bg-surface"}`}>{body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-foreground-muted">들판의 채팅은 저장하지 않아 여기서 볼 수 없어요.</p>
        </section>
        <div className="grid gap-4">
          <section className={CARD}>
            <h2 className="text-xs text-foreground-muted">신고당한 분</h2>
            <p className="mb-3 font-bold wrap-anywhere">{report.reportedDogName} 보호자</p>
            <dl className="grid gap-2 text-sm">
              <Fact label="모임에서">{isReportedHost ? "모임장" : "참가자"}</Fact>
              <Fact label="다른 강아지를 만나면">{walkGreeting ? labelOf(GREETINGS, walkGreeting) : "입력 안 함"}</Fact>
              <Fact label="문 적">{walkBite ? labelOf(BITES, walkBite) : "입력 안 함"}</Fact>
              <Fact label="산책에서 신고당한 횟수">{report.reportCount}번</Fact>
            </dl>
            <p className="mt-2 text-xs text-foreground-muted">성향은 신고할 때 적혀 있던 것이에요.</p>
          </section>
          <section className={CARD}>
            <dl className="grid gap-2 text-sm">
              <Fact label="신고한 분">{report.reporterDogName ? `${report.reporterDogName} 보호자` : "강아지를 지운 보호자"}</Fact>
              <Fact label="신고한 때">{when(report.createdAt)}</Fact>
              {handledAt && <Fact label="처리한 때">{when(handledAt)}</Fact>}
            </dl>
          </section>
          {!handledAt && (
            <button type="button" disabled={isBusy} onClick={() => void handle(() => handleReport(reportId))}
              className="min-h-12 rounded-xl bg-brand px-4 text-sm font-bold text-white transition hover:bg-brand-hover disabled:opacity-60">처리함으로 바꾸기</button>
          )}
          <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
        </div>
      </div>
    </>
  );
}
