import { useLayoutEffect, useRef } from "react";
import { timeText } from "../text";
import type { PenpalLetter } from "../types";

/** 주고받은 편지. 내 편지는 오른쪽 말풍선, 받은 편지는 왼쪽 큰 글씨다. 열거나 보낼 때 마지막 편지로 내려간다. */
export function LetterList({ letters, name }: { letters: PenpalLetter[]; name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const now = new Date();

  useLayoutEffect(() => {
    const box = ref.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [letters.length]);

  return (
    // 글만 있어 키보드로도 넘겨 볼 수 있게 초점을 받는다
    <div ref={ref} role="region" aria-label="주고받은 편지" tabIndex={0} className="flex flex-col overflow-y-auto overscroll-contain max-lg:max-h-[42svh] lg:min-h-0 lg:flex-1">
      <ol className="mt-auto flex flex-col gap-6 py-1">
        {letters.map(({ letterId, isMine, body, createdAt }) => (
          <li key={letterId} className={`flex flex-col gap-1.5 ${isMine ? "items-end" : "items-start"}`}>
            <span className="sr-only">{isMine ? "내 편지" : `${name} 보호자의 편지`}</span>
            <p className={`whitespace-pre-wrap wrap-anywhere ${isMine
              ? "max-w-[88%] rounded-[22px] rounded-br-md bg-brand-soft px-[18px] py-3 text-[15px] font-medium leading-[1.5] text-brand"
              : "text-[20px] font-bold leading-[1.45] tracking-[-0.025em]"}`}>
              {body}
            </p>
            <time dateTime={createdAt} className="text-[12px] text-foreground-muted">{timeText(createdAt, now)}</time>
          </li>
        ))}
      </ol>
    </div>
  );
}
