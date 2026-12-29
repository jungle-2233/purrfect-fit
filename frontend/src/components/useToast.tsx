"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

/** 두 문장짜리 안내도 읽을 수 있는 시간 */
const SHOW_MS = 5000;

const TONES = {
  done: { mark: "✓", color: "bg-safe text-white" },
  /** 일부만 됐을 때 */
  partial: { mark: "!", color: "bg-warn-soft text-warn" },
  /** 안 됐을 때. 놓치지 않게 닫을 때까지 남는다. */
  failed: { mark: "!", color: "bg-danger text-white" },
};

type Options = {
  tone?: keyof typeof TONES;
  /** 둘째 줄에 적는 설명 */
  detail?: string;
  /** 이어서 할 일 버튼이나 링크. 모양은 toastAction을 쓴다. */
  action?: ReactNode;
};

export const toastAction = "flex min-h-11 shrink-0 items-center rounded-full bg-surface-muted px-[18px] text-[14px] font-bold whitespace-nowrap text-brand hover:bg-brand-soft";

/**
 * 화면 아래쪽에 뜨는 알약 모양 안내. toast는 화면에 넣어 두고, 저장이 끝나면 showToast를 부른다.
 * 다른 주소로 옮기면 함께 사라진다. 사라져도 되는 안내에만 쓰고, 꼭 답을 받아야 하면 useConfirm을 쓴다.
 */
export function useToast() {
  // 같은 문구를 이어서 띄워도 시간을 처음부터 다시 재도록 객체로 둔다.
  const [shown, setShown] = useState<({ message: string } & Options) | null>(null);
  const isFailed = shown?.tone === "failed";

  useEffect(() => {
    if (!shown || isFailed) return;
    const timer = window.setTimeout(() => setShown(null), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [shown, isFailed]);

  const showToast = useCallback((message: string, options?: Options) => setShown({ message, ...options }), []);
  const hideToast = useCallback(() => setShown(null), []);
  const { mark, color } = TONES[shown?.tone ?? "done"];

  return {
    showToast,
    hideToast,
    // 화면 읽기 프로그램이 새 안내를 읽도록 문구가 없을 때도 자리를 남겨 둔다.
    toast: (
      <div role="status" className="fixed bottom-8 left-1/2 z-50 w-max max-w-[calc(100vw-24px)] -translate-x-1/2">
        {shown && (
          <div className={`flex min-h-[60px] items-center gap-3 rounded-[30px] bg-white py-2 pl-2 text-foreground shadow-[0_14px_30px_rgba(42,33,30,0.2)] ring-1 ring-surface-border ${isFailed || shown.action ? "pr-2" : "pr-[26px]"}`}>
            <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-full text-[20px] font-bold ${color}`}>{mark}</span>
            <div className="min-w-0 break-keep">
              <p className="text-[16px] leading-[1.35] font-bold tracking-[-0.01em]">{shown.message}</p>
              {shown.detail && <p className="mt-px text-[14px] leading-[1.4] text-foreground-muted">{shown.detail}</p>}
            </div>
            {shown.action}
            {isFailed && (
              <button type="button" aria-label="알림 닫기" onClick={hideToast} className="grid size-11 shrink-0 place-items-center rounded-full text-[22px] text-foreground-muted hover:bg-surface-muted">
                <span aria-hidden>×</span>
              </button>
            )}
          </div>
        )}
      </div>
    ),
  };
}
