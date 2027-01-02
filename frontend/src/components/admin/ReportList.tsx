"use client";

import Link from "next/link";
import type { ReportPage, ReportStatus } from "@/lib/adminReports";
import { AdminFailureCard } from "./AdminFailureCard";
import { Pill } from "./Pill";
import { useReports } from "./useReports";

/** 신고 한 줄. 화면에 보일 글로 바꾼 것 */
export type ReportRow = {
  reportId: string;
  time: string;
  reason: string;
  detail: string | null;
  /** 신고당한 보호자 */
  name: string;
  reportCount: number;
  isSuspended?: boolean;
};

type Props<Report> = {
  title: string;
  note: string;
  /** 목록 화면의 주소 */
  url: string;
  status: ReportStatus;
  page: number;
  fetchReports: (status: ReportStatus, page: number) => Promise<ReportPage<Report>>;
  toRow: (report: Report, now: Date) => ReportRow;
};

const TABS: { status: ReportStatus; label: string; empty: string }[] = [
  { status: "received", label: "확인 전", empty: "확인할 신고가 없어요." },
  { status: "handled", label: "처리함", empty: "처리한 신고가 없어요." },
];
/** 이만큼 신고당했으면 눈에 띄게 보여 준다. */
const MANY_REPORTS = 3;

const SMALL_BUTTON = "inline-flex min-h-9 items-center rounded-xl border border-surface-border bg-white px-3.5 text-[13px] font-bold whitespace-nowrap text-brand transition hover:border-brand";

/** 신고 목록. 확인 전과 처리함을 나눠 새 신고부터 보여 준다. */
export function ReportList<Report>({ title, note, url, status, page, fetchReports, toRow }: Props<Report>) {
  const { reports, failure, retry } = useReports(fetchReports, status, page);
  const listUrl = (toStatus: ReportStatus, toPage = 1) => `${url}?status=${toStatus}${toPage > 1 ? `&page=${toPage}` : ""}`;
  if (failure) return <AdminFailureCard failure={failure} path={listUrl(status, page)} listPath={url} onRetry={retry} />;

  return (
    <>
      <div className="grid gap-1">
        <h1 className="text-[22px] leading-7 font-extrabold tracking-tight">{title}</h1>
        <p className="text-xs text-foreground-muted">{note}</p>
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
        {reports && reports.items.length > 0 && <ReportTable rows={reports.items.map((report) => toRow(report, new Date()))} url={url} />}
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

function ReportTable({ rows, url }: { rows: ReportRow[]; url: string }) {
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
          {rows.map(({ name, ...report }) => (
            <tr key={report.reportId} className="border-b border-surface-muted last:border-0 [&>td]:px-2 [&>td]:py-3">
              <td className="sm:whitespace-nowrap">{report.time}</td>
              <td>
                {report.reason}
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
                <Link href={`${url}/${report.reportId}`} aria-label={`${name} 신고 보기`} className={SMALL_BUTTON}>보기</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
