"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

/** 두 문장짜리 안내도 읽을 수 있는 시간 */
const SHOW_MS = 5000;

/**
 * 화면 아래쪽에 떴다가 저절로 사라지는 안내. toast는 화면에 넣어 두고, 저장이 끝나면 showToast를 부른다.
 * 문구 옆에 버튼을 두려면 <>문구 <button /></>처럼 넘긴다.
 * 다른 주소로 옮기면 함께 사라진다. 사라져도 되는 안내에만 쓰고, 꼭 답을 받아야 하면 useConfirm을 쓴다.
 */
export function useToast() {
  // 같은 문구를 이어서 띄워도 시간을 처음부터 다시 재도록 객체로 둔다.
  const [shown, setShown] = useState<{ message: ReactNode } | null>(null);

  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const showToast = useCallback((message: ReactNode) => setShown({ message }), []);

  return {
    showToast,
    // 화면 읽기 프로그램이 새 안내를 읽도록 문구가 없을 때도 자리를 남겨 둔다.
    toast: (
      <p role="status" className={shown ? "fixed bottom-8 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-2xl bg-brand px-5 py-4 text-center text-sm font-bold break-keep text-white shadow-xl" : "sr-only"}>
        {shown?.message}
      </p>
    ),
  };
}
