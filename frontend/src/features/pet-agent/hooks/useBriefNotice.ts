import { useEffect, useState } from "react";

const SHOW_MS = 2000;

/** 잠깐 보였다가 저절로 사라지는 안내 문구. 다시 누르면 시간을 새로 센다. */
export function useBriefNotice() {
  const [notice, setNotice] = useState<{ text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return { noticeText: notice?.text ?? null, showNotice: (text: string) => setNotice({ text }) };
}
