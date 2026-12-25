"use client";

import type { ReactNode } from "react";
import { useUnfold } from "../hooks/useUnfold";

const FRAME =
  "pointer-events-none absolute inset-0 rounded-[26px] border-[1.5px] border-dashed border-[#4a2f27]/60";

interface UnfoldingBoxProps {
  label: string;
  /** 처음 나타날 때 위에서 아래로 펼칠지. 나타난 뒤에 바뀌는 값은 쓰지 않는다. */
  unfolds: boolean;
  /** 상자 아래에 이어지는 내용. 상자가 다 펼쳐진 뒤에 드러난다. */
  after: ReactNode;
  children: ReactNode;
}

/** 위쪽에 이름표가 붙은 점선 상자 */
export function UnfoldingBox({ label, unfolds, after, children }: UnfoldingBoxProps) {
  const { content, frame, bottomLine, rest, trigger } = useUnfold(unfolds);

  return (
    <div className="space-y-5">
      <section className="relative">
        <div ref={frame} aria-hidden className={FRAME} />
        {/* 펼치는 동안에만 보이는 아래쪽 점선 */}
        <div ref={bottomLine} aria-hidden className={`${FRAME} invisible`} />
        <span ref={trigger} aria-hidden className="pointer-events-none absolute inset-x-0 top-[100px] bottom-0" />
        <div ref={content} className="relative p-[11.5px]">
          {children}
        </div>
        <span className="absolute -top-[14px] right-[20px] rounded-[8px] bg-brand px-[12px] py-[4px] text-[12px] font-bold text-white">
          {label}
        </span>
      </section>
      <div ref={rest} className="space-y-5 empty:hidden">
        {after}
      </div>
    </div>
  );
}
