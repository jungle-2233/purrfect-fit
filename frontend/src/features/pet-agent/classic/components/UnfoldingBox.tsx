import type { ReactNode } from "react";
import { BOX_PART } from "../pushMotion";

const FRAME =
  "pointer-events-none absolute inset-0 rounded-[26px] border-[1.5px] border-dashed border-[#4a2f27]/60";

/** 위쪽에 이름표가 붙은 점선 상자. 조건을 보내면 pushMotion이 위에서 아래로 펼친다. */
export function UnfoldingBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section {...BOX_PART.box} className="relative">
      <div {...BOX_PART.sides} aria-hidden className={FRAME} />
      {/* 펼치는 동안에만 보이는 아래쪽 점선 */}
      <div {...BOX_PART.bottomLine} aria-hidden className={`${FRAME} invisible`} />
      <div {...BOX_PART.content} className="relative p-[11.5px]">
        {children}
      </div>
      <span className="absolute -top-[14px] right-[20px] rounded-[8px] bg-brand px-[12px] py-[4px] text-[12px] font-bold text-white">
        {label}
      </span>
    </section>
  );
}
