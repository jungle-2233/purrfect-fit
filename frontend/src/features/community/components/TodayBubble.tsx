import type { ReactNode, Ref } from "react";
import { tagStyle } from "./styles";

/** 우리 아이가 말하는 오늘의 소식. children에는 누를 버튼을 넣는다. */
export function TodayBubble({ dogName, title, detail, titleRef, children }: { dogName: string; title: string; detail?: string; titleRef: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  return (
    <div className="relative mb-5 w-full max-w-[372px] rounded-[26px] bg-white px-[22px] py-5 shadow-[0_14px_34px_rgba(74,46,39,0.1)]">
      <p className={tagStyle}>{dogName}의 오늘</p>
      <h1 ref={titleRef} tabIndex={-1} className="mt-2.5 text-[24px] leading-[1.35] font-bold tracking-[-0.03em] break-keep whitespace-pre-line outline-none sm:text-[26px]">{title}</h1>
      {detail && <p className="mt-1 line-clamp-2 text-[14px] break-keep text-foreground-muted">{detail}</p>}
      {children && <div className="mt-3.5 flex flex-wrap gap-2">{children}</div>}
      <span aria-hidden className="absolute -bottom-[11px] left-1/2 -ml-[11px] size-[22px] rotate-45 rounded bg-white" />
    </div>
  );
}
