import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { isUnread, SLOT_MAX, threadText } from "../text";
import type { PenpalThread } from "../types";

/** 편지함의 묶음 하나. 누르면 그 상대와의 대화창이 열린다. hasLimit이면 "2/3"처럼 남은 자리를 알려 준다. */
export function ThreadList({ title, threads, hasLimit = false, isSuspended }: { title: string; threads: PenpalThread[]; hasLimit?: boolean; isSuspended?: boolean }) {
  const now = new Date();
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex justify-between text-[14px] font-bold">
        {title}
        {hasLimit && <span className="font-medium text-foreground-muted">{threads.length}/{SLOT_MAX}</span>}
      </h3>
      <ul className="flex flex-col gap-2.5">
        {threads.map((thread) => (
          <li key={thread.penpalId}>
            <Link
              href={`/penpal?id=${thread.penpalId}`}
              className="flex min-h-[72px] items-center gap-3 rounded-[22px] bg-white/55 py-2.5 pr-4 pl-3 transition hover:bg-white"
            >
              <AssetImage src={thread.dog.imageUrl ?? ""} alt="" className="size-[46px] shrink-0 rounded-full bg-brand-soft object-cover object-top" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-bold wrap-anywhere">{thread.dog.name} 보호자</span>
                <span className="text-[13px] text-foreground-muted">{threadText(thread, now, isSuspended)}</span>
              </span>
              {isUnread(thread) && <span role="img" aria-label="읽지 않은 편지" className="size-2.5 shrink-0 rounded-full bg-danger" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
