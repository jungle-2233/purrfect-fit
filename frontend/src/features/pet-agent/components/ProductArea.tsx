"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { WorkspaceView } from "../types";
import { ClosetFrame } from "./ClosetFrame";
import { ClosetHangers, ClosetShelves } from "./ClosetInterior";

// 스크롤바(8px)는 카드 오른쪽 여백에 놓인다. 안쪽 폭은 바깥 폭으로 계산해서 스크롤바가 생겨도 카드 폭이 그대로다.
const SCROLLBAR =
  "[&::-webkit-scrollbar]:w-[8px] [&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-2 [&::-webkit-scrollbar-thumb]:border-solid " +
  "[&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/35 [&::-webkit-scrollbar-thumb]:bg-clip-padding " +
  "hover:[&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/60 " +
  "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-color:#cfbfb1_transparent] supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-width:thin]";

interface ProductAreaProps {
  /** 지금 보여 주는 화면. 바뀌면 새 내용이 서서히 나타난다. */
  view: WorkspaceView;
  /** 옷장에 놓인 상품 수 */
  closetItemCount: number;
  /** 이 값이 바뀌면 스크롤을 맨 위로 돌린다. */
  contentKey: string;
  noticeText: string | null;
  children: ReactNode;
}

/** 상품이 들어가는 칸. 넓은 화면(lg)에서는 이 안에서만 스크롤된다. */
export function ProductArea({
  view,
  closetItemCount,
  contentKey,
  noticeText,
  children,
}: ProductAreaProps) {
  const inCloset = view === "closet";
  const scroller = useRef<HTMLDivElement>(null);

  // 옷장이 사라지는 동안에도 마지막에 보이던 선반과 옷걸이를 그대로 둔다.
  const [shownItemCount, setShownItemCount] = useState(0);
  if (inCloset && shownItemCount !== closetItemCount) setShownItemCount(closetItemCount);

  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [contentKey]);

  return (
    // 넓은 화면에서는 입력칸 끝보다 20px 더 내려와 둘째 줄의 그림자·선반(12px)과 옷장 테두리(8px)가 잘리지 않게 한다.
    <div className="@container relative -mx-[18px] lg:-mb-[20px] lg:min-h-0 lg:flex-1">
      <ClosetFrame isVisible={inCloset} />
      <div
        ref={scroller}
        className={`relative m-[8px] rounded-[6px] lg:absolute lg:top-[8px] lg:left-[8px] lg:right-0 lg:m-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:rounded-r-none ${
          view === "results" ? "lg:bottom-[20px]" : "lg:bottom-[8px]"
        } ${SCROLLBAR}`}
      >
        <div className="relative w-[calc(100cqw-16px)] lg:min-h-full">
          <ClosetShelves isVisible={inCloset} itemCount={shownItemCount} />
          <div
            key={view}
            className="relative transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none"
          >
            {children}
          </div>
          <ClosetHangers isVisible={inCloset} itemCount={shownItemCount} />
        </div>
      </div>

      <div
        role="status"
        className="pointer-events-none sticky bottom-[24px] z-20 -mt-[36px] flex h-[36px] items-center justify-center lg:absolute lg:bottom-[44px] lg:inset-x-0 lg:mt-0"
      >
        {noticeText && (
          <span className="shadow-pawfit rounded-full bg-brand px-4 py-2 text-[13px] font-bold text-white">
            {noticeText}
          </span>
        )}
      </div>
    </div>
  );
}
