"use client";

import Link from "next/link";
import { useReports } from "../../hooks/useReports";
import { guardianName, reportReasonText, timeText } from "../../text";
import type { ReportStatus, ReportSummary } from "../../types";
import { AdminFailureCard } from "./AdminFailureCard";
import { Pill } from "./Pill";

const URL = "/admin/penpal-reports";
const TABS: { status: ReportStatus; label: string; empty: string }[] = [
  { status: "received", label: "확인 전", empty: "확인할 신고가 없어요." },
  { status: "handled", label: "처리함", empty: "처리한 신고가 없어요." },
];
/** 이만큼 신고당했으면 눈에 띄게 보여 준다. */
const MANY_REPORTS = 3;

const SMALL_BUTTON = "inline-flex min-h-9 items-center rounded-xl border border-surface-border bg-white px-3.5 text-[13px] font-bold whitespace-nowrap text-brand transition hover:border-brand";

const listUrl = (status: ReportStatus, page = 1) => `${URL}?status=${status}${page > 1 ? `&page=${page}` : ""}`;

/** 개개팅 신고 목록. 확인 전과 처리함을 나눠 새 신고부터 보여 준다. */
export function ReportListPage({ status, page }: { status: ReportStatus; page: number }) {
  const { reports, failure, retry } = useReports(status, page);
  if (failure) return <AdminFailureCard failure={failure} path={listUrl(status, page)} onRetry={retry} />;

  return (
    <>
      <div className="grid gap-1">
        <h1 className="text-[22px] leading-7 font-extrabold tracking-tight">개개팅 신고</h1>
        <p className="text-xs text-foreground-muted">신고된 편지는 처리한 뒤 90일이 지나면 지워져요.</p>
      </div>
      <section className="rounded-2xl border border-surface-border bg-white p-5">
        <nav aria-label="신고 상태" className="mb-3 flex gap-1.5">
          {TABS.map((tab) => (
            <Link key={tab.status} href={listUrl(tab.status)} aria-current={tab.status === status ? "page" : undefined}
              className={`rounded-full px-3.5 py-2 text-xs font-bold transition ${tab.status === status ? "bg-brand text-white" : "bg-surface-muted text-foreground-muted hover:text-brand"}`}>
              {tab.label}
            </Link>
          ))}
        </nav>
        {!reports && <p role="status" className="py-10 text-center text-sm text-foreground-muted">신고를 불러오는 중이에요.</p>}
        {reports?.items.length === 0 && <p className="py-10 text-center text-sm text-foreground-muted">{TABS.find((tab) => tab.status === status)?.empty}</p>}
        {reports && reports.items.length > 0 && <ReportTable reports={reports.items} />}
        {reports && (page > 1 || reports.hasMore) && (
          <nav aria-label="쪽 이동" className="mt-4 flex items-center justify-center gap-3 text-sm">
            {page > 1 && <Link href={listUrl(status, page - 1)} className={SMALL_BUTTON}>이전</Link>}
            <span className="text-foreground-muted">{page}쪽</span>
            {reports.hasMore && <Link href={listUrl(status, page + 1)} className={SMALL_BUTTON}>다음</Link>}
          </nav>
        )}
      </section>
    </>
  );
}

function ReportTable({ reports }: { reports: ReportSummary[] }) {
  const now = new Date();
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-foreground-muted">
          <tr className="border-b border-surface-border [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-bold">
            <th scope="col">신고한 때</th>
            <th scope="col">이유</th>
            <th scope="col">신고당한 보호자</th>
            {/* 휴대폰에서는 자리가 좁아 상세에서만 보여 준다 */}
            <th scope="col" className="max-sm:hidden">신고당한 횟수</th>
            <th scope="col"><span className="sr-only">자세히 보기</span></th>
          </tr>
        </thead>
        <tbody>
          {reports.map((report) => {
            const name = guardianName(report.reportedDogName);
            return (
              <tr key={report.reportId} className="border-b border-surface-muted last:border-0 [&>td]:px-2 [&>td]:py-3">
                <td className="whitespace-nowrap">{timeText(report.createdAt, now)}</td>
                <td>
                  {reportReasonText(report.reason)}
                  {report.detail && <span className="line-clamp-1 max-w-[260px] text-xs text-foreground-muted wrap-anywhere">{report.detail}</span>}
                </td>
                <td>
                  <span className="flex flex-wrap items-center gap-2 wrap-anywhere">
                    {name}
                    {report.isSuspended && <Pill tone="warn">정지 중</Pill>}
                  </span>
                </td>
                <td className="max-sm:hidden">{report.reportCount >= MANY_REPORTS ? <Pill tone="danger">{`${report.reportCount}번`}</Pill> : `${report.reportCount}번`}</td>
                <td className="text-right">
                  <Link href={`${URL}/${report.reportId}`} aria-label={`${name} 신고 보기`} className={SMALL_BUTTON}>보기</Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
