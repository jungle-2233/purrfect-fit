import Link from "next/link";
import { useState } from "react";
import { toDateString, toDotDate } from "@/lib/date";
import { consultPath } from "../text";
import type { Consult } from "../types";
import { ConsultBadge } from "./ConsultBadge";
import { cardStyle, softButton } from "./styles";

const FIRST_COUNT = 3;

/** 상담 첫 화면에서 펼쳐 보는 지난 상담. 수의사에게 보낸 상담만 있고 최신순이다. */
export function PastConsults({ consults, isFailed }: { consults: Consult[] | null; isFailed: boolean }) {
  const [shown, setShown] = useState(0);
  if (!consults && isFailed) return <p role="alert" className="mt-3 text-center text-[13px] break-keep text-foreground-muted">지난 상담을 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (!consults?.length) return null;
  return (
    <section aria-label="지난 상담" className="mt-3 flex flex-col items-center gap-3">
      <button type="button" aria-expanded={shown > 0} onClick={() => setShown(shown > 0 ? 0 : FIRST_COUNT)} className={softButton}>
        {shown > 0 ? "지난 상담 접기" : `지난 상담 ${consults.length}개 보기`}
      </button>
      {shown > 0 && (
        <div className={`w-full max-w-[560px] ${cardStyle} py-2`}>
          <ul className="divide-y divide-surface-border">
            {consults.slice(0, shown).map(({ consultId, status, question, pet, sentAt }) => (
              <li key={consultId}>
                <Link href={consultPath(consultId)} scroll={false} className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1 py-3 text-[14px] hover:underline">
                  <ConsultBadge status={status} />
                  <b className="min-w-0 flex-1 truncate max-sm:order-last max-sm:basis-full">{question}</b>
                  <span className="text-[13px] text-foreground-muted max-sm:ml-auto">{[pet.name, sentAt && toDotDate(toDateString(new Date(sentAt)))].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
          {consults.length > shown && (
            <button type="button" onClick={() => setShown(consults.length)} className="min-h-11 w-full cursor-pointer text-[14px] font-bold text-brand underline">{consults.length - shown}개 더 보기</button>
          )}
        </div>
      )}
    </section>
  );
}
