import Link from "next/link";
import type { Ref } from "react";
import { replyQuoteHref, splitReply, type ReplyItem } from "../replyText";

function ItemList({ items }: { items: ReplyItem[] }) {
  return (
    <ul className="space-y-3 pt-1 text-[15px]">
      {items.map(({ name, note }, index) => (
        <li key={index} className="leading-[1.55]">
          <p className="font-bold text-foreground">{name}</p>
          <p className="text-foreground-muted">{note}</p>
        </li>
      ))}
    </ul>
  );
}

interface ReplyTextProps {
  text: string;
  /** 지난 답변은 작고 흐리게 보여 준다 */
  isPast?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** 펫 에이전트의 답변: 가장 중요한 한 문장만 굵게, 상품별 내용은 항목으로 보여 준다. 고르지 않은 이유는 접어 둔다. */
export function ReplyText({ text, isPast = false, ref }: ReplyTextProps) {
  const { text: parts, compared, passed } = splitReply(text);
  return (
    <div className="break-keep wrap-anywhere">
      <div ref={ref} role={isPast ? undefined : "status"}
        className={isPast ? "text-[15px] leading-[1.6] text-foreground-muted" : "space-y-2 text-[16px] leading-[1.65] text-foreground"}>
        {isPast && <span className="sr-only">펫 에이전트: </span>}
        {parts.map((part, index) => {
          const href = replyQuoteHref(part.text);
          return href ? (
            <p key={index}>
              <Link href={href} className="inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-4">
                견적 확인
              </Link>
            </p>
          ) : (
            <p key={index} className={part.isKey && !isPast ? "text-[20px] font-bold leading-[1.45] tracking-[-0.025em]" : undefined}>{part.text}</p>
          );
        })}
        {compared.length > 0 && <ItemList items={compared} />}
      </div>
      {passed.length > 0 && (
        <details className="group mt-2 text-[15px]"
          onToggle={(event) => event.currentTarget.open && event.currentTarget.scrollIntoView({ block: "nearest" })}>
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 font-bold text-brand [&::-webkit-details-marker]:hidden">
            다른 상품 {passed.length}개를 뺀 이유
            <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </summary>
          <ItemList items={passed} />
        </details>
      )}
    </div>
  );
}
