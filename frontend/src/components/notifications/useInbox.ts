import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiRequest } from "@/lib/apiClient";
import { applyRead, internalLink, NOTICE_OPENED, type Inbox, type Notice } from "./inbox";

export function useInbox(enabled: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<Inbox>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string>();
  const [now, setNow] = useState(0);
  const currentPage = useRef(1);
  const request = useRef<AbortController | null>(null);
  const writing = useRef<AbortController | null>(null);

  const loadPage = useCallback(async (page: number) => {
    if (!enabled || writing.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await apiRequest<Inbox>("/api/notifications?page=" + page, {
        signal: controller.signal, cache: "no-store",
      });
      if (controller.signal.aborted) return;
      currentPage.current = result.page;
      setData(result);
      setNow(Date.now());
      setError("");
    } catch {
      if (!controller.signal.aborted) setError("알림을 불러오지 못했어요.");
    }
  }, [enabled]);

  const refresh = useCallback(() => loadPage(currentPage.current), [loadPage]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(refresh, 0);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      request.current?.abort();
      writing.current?.abort();
      writing.current = null;
    };
  }, [enabled, refresh, pathname]);

  async function open(item: Notice, close: () => void) {
    if (writing.current) return;
    if (!item.readAt) {
      request.current?.abort();
      const controller = new AbortController();
      writing.current = controller;
      setPending(item.id);
      try {
        const updated = await apiRequest<Notice>("/api/notifications/" + item.id + "/read", {
          method: "PATCH", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setData((current) => current && applyRead(current, updated));
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("읽음 처리에 실패했어요. 알림을 다시 눌러 주세요.");
        return;
      } finally {
        if (writing.current === controller) writing.current = null;
        setPending(undefined);
      }
    }
    const href = internalLink(item.link);
    if (href) {
      close();
      // 같은 주소로 이동하면 현재 화면의 데이터 조회가 다시 실행되지 않는다.
      if (href === pathname) {
        window.dispatchEvent(new CustomEvent(NOTICE_OPENED, { detail: href }));
      }
      router.push(href);
      window.dispatchEvent(new Event(NOTICE_OPENED));
    }
  }

  return { data, now, pending, error, refresh, loadPage, open };
}
