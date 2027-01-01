import Link from "next/link";
import { consultPath } from "../text";
import type { Consult } from "../types";
import { cardDetail, ConsultBadge } from "./ConsultBadge";

/** 홈 맨 위에 한 줄로 알리는 진행 중인 상담. 누르면 메인 안에서 상담을 연다. */
export function ConsultStrip({ consult }: { consult: Consult }) {
  return (
    <Link href={consultPath(consult.consultId)} scroll={false} aria-label={`진행 중인 상담: ${consult.question}`}
      className="mx-auto flex min-h-11 max-w-full items-center gap-2.5 rounded-full bg-white px-[18px] text-[14px] hover:bg-surface">
      <ConsultBadge status={consult.status} />
      <b className="min-w-0 truncate">{consult.question}</b>
      <span className="shrink-0 text-foreground-muted max-sm:hidden">{cardDetail(consult)}</span>
      <span aria-hidden className="text-foreground-muted">›</span>
    </Link>
  );
}
