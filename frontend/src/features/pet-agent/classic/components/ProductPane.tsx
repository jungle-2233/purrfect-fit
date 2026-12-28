"use client";

import type { ReactNode } from "react";
import { usePushAway } from "../hooks/usePushAway";
import type { WorkspaceView } from "../../types";

// 스크롤바(8px)는 카드 오른쪽 여백에 놓인다. 안쪽 폭은 바깥 폭으로 계산해서 스크롤바가 생겨도 카드 폭이 그대로다.
const SCROLLBAR =
  "[&::-webkit-scrollbar]:w-[8px] [&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-2 [&::-webkit-scrollbar-thumb]:border-solid " +
  "[&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/35 [&::-webkit-scrollbar-thumb]:bg-clip-padding " +
  "hover:[&::-webkit-scrollbar-thumb]:bg-[#8a6a52]/60 " +
  "supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-color:#cfbfb1_transparent] supports-[not_selector(::-webkit-scrollbar)]:[scrollbar-width:thin]";

interface ProductPaneProps {
  view: WorkspaceView;
  /** 옆으로 밀려나는 중인지 */
  isLeaving: boolean;
  onScroll: (top: number) => void;
  children: ReactNode;
}

/** 화면 하나. 조건을 보내면 이 칸 안에서 새 화면이 원래 상품을 아래로 밀어낸다. */
export function ProductPane({ view, isLeaving, onScroll, children }: ProductPaneProps) {
  const { pane, current, outgoing } = usePushAway(view, children);
  const layers = outgoing ? [outgoing, current] : [current];

  return (
    // 좁은 화면에서는 두 층을 같은 격자 칸에 겹친다. position을 바꾸면 위쪽 답변이 길어질 때
    // 브라우저가 스크롤을 맞춰 주지 않아서 상품이 튄다.
    <div
      ref={pane}
      inert={isLeaving}
      className={`max-lg:grid max-lg:grid-cols-[minmax(0,1fr)] max-lg:items-start lg:absolute lg:inset-0 ${
        isLeaving ? "max-lg:absolute max-lg:inset-x-0 max-lg:top-0" : ""
      }`}
    >
      {layers.map((layer) => {
        const isOutgoing = layer === outgoing;
        return (
          <div
            key={layer.id}
            inert={isOutgoing}
            onScroll={(event) => {
              if (!isLeaving && !isOutgoing) onScroll(event.currentTarget.scrollTop);
            }}
            className={`max-lg:[grid-area:1/1] lg:absolute lg:inset-x-0 lg:top-0 lg:overflow-x-hidden lg:overscroll-contain ${
              isOutgoing ? "lg:overflow-y-hidden" : "lg:overflow-y-auto"
            } ${layer.view === "results" ? "lg:bottom-[12px]" : "lg:bottom-0"} ${SCROLLBAR}`}
          >
            <div className="w-[calc(100cqw-16px)] max-sm:w-[calc(100cqw-12px)]">{layer.content}</div>
          </div>
        );
      })}
    </div>
  );
}
