"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { useViewSlide } from "../hooks/useViewSlide";
import type { ViewArrival, WorkspaceView } from "../types";

// 스크롤바(8px)는 카드 오른쪽 여백에 놓인다. 안쪽 폭은 바깥 폭으로 계산해서 스크롤바가 생겨도 카드 폭이 그대로다.
const SCROLLBAR =
  "[&::-webkit-scrollbar]:w-[8px] [&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-2 [&::-webkit-scrollbar-thumb]:border-solid " +
  "[&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/35 [&::-webkit-scrollbar-thumb]:bg-clip-padding " +
  "hover:[&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/60 " +
  "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-color:#cfbfb1_transparent] supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-width:thin]";

interface ProductAreaProps {
  view: WorkspaceView;
  /** view가 바뀔 때의 효과 */
  arrival: ViewArrival;
  /** 이 값이 바뀌면 스크롤을 맨 위로 돌린다. */
  contentKey: string;
  /** 상품 칸의 스크롤 위치. 처음 나타날 때 이 자리에서 시작하고, 스크롤할 때마다 적어 둔다. */
  paneScrollRef: RefObject<number>;
  noticeText: string | null;
  children: ReactNode;
}

/** 상품이 들어가는 칸. 넓은 화면(lg)에서는 이 안에서만 스크롤된다. */
export function ProductArea({
  view,
  arrival,
  contentKey,
  paneScrollRef,
  noticeText,
  children,
}: ProductAreaProps) {
  const { track, current, leaving } = useViewSlide(view, children, arrival);

  const shownKey = useRef(contentKey);

  useLayoutEffect(() => {
    if (shownKey.current !== contentKey) {
      shownKey.current = contentKey;
      paneScrollRef.current = 0;
    }
    track.current?.lastElementChild?.scrollTo({ top: paneScrollRef.current, behavior: "instant" });
  }, [track, contentKey, paneScrollRef]);

  return (
    // 넓은 화면에서는 입력칸 끝보다 20px 더 내려와 둘째 줄 카드의 그림자가 잘리지 않게 한다.
    <div className="@container relative -mx-[18px] lg:-mb-[20px] lg:min-h-0 lg:flex-1">
      {/* 옆으로 움직이는 상품은 이 칸 밖에서 가린다 */}
      <div
        ref={track}
        className="relative m-[8px] overflow-clip lg:absolute lg:top-[8px] lg:right-0 lg:bottom-[8px] lg:left-[8px] lg:m-0"
      >
        {[...leaving, current].map((pane) => {
          const isLeaving = pane !== current;
          return (
            <div
              key={pane.id}
              inert={isLeaving}
              onScroll={(event) => {
                if (!isLeaving) paneScrollRef.current = event.currentTarget.scrollTop;
              }}
              className={`lg:absolute lg:inset-x-0 lg:top-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain ${
                isLeaving ? "max-lg:absolute max-lg:inset-x-0 max-lg:top-0" : ""
              } ${pane.view === "results" ? "lg:bottom-[12px]" : "lg:bottom-0"} ${SCROLLBAR}`}
            >
              <div className="w-[calc(100cqw-16px)]">{pane.content}</div>
            </div>
          );
        })}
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
