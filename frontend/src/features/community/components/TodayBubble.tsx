import type { ReactNode, Ref } from "react";
import { tagStyle } from "./styles";

type Props = {
  dogName: string;
  title: string;
  detail?: string;
  /** 상담 중에 대신 할 말. 오늘의 소식은 자리만 남겨서 말풍선 크기와 강아지 자리가 바뀌지 않는다. */
  consultTitle?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  /** 오늘의 소식 아래에 누를 버튼 */
  children?: ReactNode;
};

const titleStyle = "mt-2.5 text-[24px] leading-[1.35] font-bold tracking-[-0.03em] break-keep whitespace-pre-line outline-none sm:text-[26px]";

/** 우리 아이가 말하는 오늘의 소식. 상담 중에는 상담 이야기를 한다. */
export function TodayBubble({ dogName, title, detail, consultTitle, titleRef, children }: Props) {
  return (
    <div className="relative mb-5 grid w-full max-w-[372px] grid-cols-[minmax(0,1fr)] rounded-[26px] bg-white px-[22px] py-5 shadow-[0_14px_34px_rgba(74,46,39,0.1)]">
      <div className={`[grid-area:1/1] ${consultTitle ? "invisible" : ""}`}>
        <p className={tagStyle}>{dogName}의 오늘</p>
        <h1 ref={consultTitle ? undefined : titleRef} tabIndex={-1} className={titleStyle}>{title}</h1>
        {detail && <p className="mt-1 line-clamp-2 text-[14px] break-keep text-foreground-muted">{detail}</p>}
        {children && <div className="mt-3.5 flex flex-wrap gap-2">{children}</div>}
      </div>
      {consultTitle && (
        <div className="[grid-area:1/1]">
          <p className={tagStyle}>{dogName} 상담</p>
          <h1 ref={titleRef} tabIndex={-1} className={`${titleStyle} line-clamp-4 wrap-anywhere`}>{consultTitle}</h1>
        </div>
      )}
      <span aria-hidden className="absolute -bottom-[11px] left-1/2 -ml-[11px] size-[22px] rotate-45 rounded bg-white" />
    </div>
  );
}
