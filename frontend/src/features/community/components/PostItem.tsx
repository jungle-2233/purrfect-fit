import Link from "next/link";
import type { Tone } from "../text";
import { cardStyle } from "./styles";

const TONES: Record<Tone, string> = { done: "bg-safe-soft text-safe", wait: "bg-surface-muted text-brand", urgent: "bg-danger-soft text-danger" };

export function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-bold ${TONES[tone]}`}>{children}</span>;
}

/** 질문과 답변 앞에 붙는 Q, A. 읽어 주는 이름은 "질문", "답변"이다. */
export function Mark({ kind, className = "text-[20px]" }: { kind: "Q" | "A"; className?: string }) {
  return (
    <span className={`shrink-0 leading-[1.3] font-bold ${className} ${kind === "Q" ? "text-danger" : "text-safe"}`}>
      <span aria-hidden>{kind}</span>
      <span className="sr-only">{kind === "Q" ? "질문" : "답변"}</span>
    </span>
  );
}

type Props = { title: string; body: string; answer?: string; badge: { label: string; tone: Tone }; meta: string; href?: string };

/** 목록의 글 하나를 카드 하나로 보여 준다: 질문, 답변 하나, 지금 상태. href가 있으면 제목을 눌러 자세히 본다. */
export function PostItem({ title, body, answer, badge, meta, href }: Props) {
  return (
    <li className={`relative md:px-6 ${cardStyle}`}>
      <div className="flex gap-3">
        <Mark kind="Q" />
        <div className="min-w-0 break-words">
          <h2 className="text-[18px] leading-[1.45] font-bold">
            {href ? <Link href={href} className="after:absolute after:inset-0 hover:underline">{title}</Link> : title}
          </h2>
          <p className="line-clamp-2 text-[15px] text-foreground-muted">{body}</p>
        </div>
      </div>
      {answer && (
        <div className="mt-3 flex gap-3 rounded-xl bg-surface px-3.5 py-3">
          <Mark kind="A" />
          <p className="line-clamp-2 min-w-0 text-[15px] leading-[1.6] break-words">{answer}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-foreground-muted">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <span>{meta}</span>
      </div>
    </li>
  );
}
