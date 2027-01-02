import Link from "next/link";
import type { ReactNode } from "react";
import { Pill } from "./Pill";

export const CARD = "rounded-2xl border border-surface-border bg-white p-5";

/** 신고 한 건의 맨 위: 목록으로 가는 링크, 이유, 처리했는지, 적은 글 */
export function ReportHead({ listUrl, reason, detail, isHandled }: { listUrl: string; reason: string; detail: string | null; isHandled: boolean }) {
  return (
    <div className="grid justify-items-start gap-2">
      <Link href={`${listUrl}?status=${isHandled ? "handled" : "received"}`} className="inline-flex min-h-11 items-center text-[13px] font-bold text-foreground-muted hover:text-brand">← 신고 목록</Link>
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-[22px] leading-7 font-extrabold tracking-tight">{reason}</h1>
        {isHandled ? <Pill tone="safe">처리함</Pill> : <Pill tone="warn">확인 전</Pill>}
      </div>
      {detail && <p className="text-sm leading-6 whitespace-pre-line wrap-anywhere">{detail}</p>}
    </div>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-foreground-muted">{label}</dt>
      <dd className="text-right wrap-anywhere">{children}</dd>
    </div>
  );
}
