import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";
import { bagGroups, nextBagView, type BagView } from "../recommendationPanel";
import type { Turn } from "../talkStore";
import type { ShoppingProduct, ShoppingRow, ShoppingTurnResponse } from "../types";

interface BagTabsProps {
  turn: Turn;
  answer: ShoppingTurnResponse | null;
  chosen: ShoppingProduct[];
  notice?: string | null;
  order: React.ReactNode;
  children: (groups: ReturnType<typeof bagGroups>, active?: ShoppingRow) => React.ReactNode;
}

/** 탭은 보이는 목록만 바꾼다. 상품 선택과 담기는 모든 품목에 걸쳐 유지한다. */
export function BagTabs({ turn, answer, chosen, notice, order, children }: BagTabsProps) {
  const panelId = useId();
  const tabList = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<BagView>({});
  const rows = answer?.table?.filter(row => row.key !== "stock") ?? [];
  const tabs = rows.length > 1 ? [undefined, ...rows] : [];
  const nextView = nextBagView(view, turn, rows);
  if (nextView !== view) setView(nextView);
  const active = tabs.find(row => row?.key === view.key);
  function chooseTab(key?: string) {
    setView({ key, manual: turn.status === "sending", lastAnswer: view.lastAnswer });
  }

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [view.key]);

  useLayoutEffect(() => {
    const list = tabList.current;
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && tab) {
      const bounds = list.getBoundingClientRect();
      const rect = tab.getBoundingClientRect();
      list.scrollLeft += Math.min(0, rect.left - bounds.left) || Math.max(0, rect.right - bounds.right);
    }

    // 상품 영역 안에서만 이동한다. 대화 입력 포커스와 페이지의 세로 위치는 그대로 둔다.
    const container = panel.current;
    if (!container || !view.target) return;
    const card = view.target.productId
      ? container.querySelector<HTMLElement>(`[data-product-id="${CSS.escape(view.target.productId)}"]`)
      : null;
    // 접힌 묶음 안의 상품은 위치를 잴 수 없어 먼저 펼친다.
    for (let group = card?.closest("details"); group; group = group.parentElement?.closest("details")) group.open = true;
    container.scrollTop = card
      ? container.scrollTop + card.getBoundingClientRect().top - container.getBoundingClientRect().top
      : 0;
  }, [view.key, view.target]);

  return (
    <>
      {tabs.length > 0 && (
        <div ref={tabList} role="tablist" aria-label="요청 품목" className="flex shrink-0 gap-1.5 overflow-x-auto">
          {tabs.map((row, index) => {
            const selected = row === active;
            const picked = row?.cards.some(card => card.bucket !== "excluded" &&
              chosen.some(item => item.productId === card.productId));

            return (
              <button key={row?.key ?? "all"} type="button" role="tab" id={`${panelId}-${index}`}
                aria-controls={panelId} aria-selected={selected} tabIndex={selected ? 0 : -1}
                onClick={() => chooseTab(row?.key)}
                onKeyDown={event => {
                  const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
                    ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
                  if (next === undefined) return;

                  event.preventDefault();
                  chooseTab(tabs[next]?.key);
                  document.getElementById(`${panelId}-${next}`)?.focus();
                }}
                className="flex min-h-11 min-w-14 flex-auto shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-brand/20 bg-white/70 px-2.5 text-[14px] font-bold text-brand aria-selected:border-brand aria-selected:bg-brand aria-selected:text-white focus-visible:outline-2 focus-visible:-outline-offset-4">
                {row?.label ?? "전체"}
                {picked && <>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <path d="m2.5 8.5 3.6 3.4L13.6 4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="sr-only">고른 상품 있음</span>
                </>}
              </button>
            );
          })}
        </div>
      )}
      {notice && <p role="status" className="text-[13px] text-foreground-muted">{notice}</p>}
      <div ref={panel} id={panelId} className="min-h-0 flex-1 space-y-4 overflow-y-auto scroll-fade"
        role={tabs.length ? "tabpanel" : undefined} tabIndex={tabs.length ? 0 : undefined}
        aria-labelledby={tabs.length ? `${panelId}-${tabs.indexOf(active)}` : undefined}>
        {/* 탭별 목록만 교체하고 함께 주문할 사료와 확인 상태는 유지한다. */}
        <Fragment key={active?.key ?? "all"}>{children(bagGroups(answer, active?.key), active)}</Fragment>
        {order}
      </div>
    </>
  );
}
