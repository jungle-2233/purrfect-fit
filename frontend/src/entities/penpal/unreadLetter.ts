import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";
import { apiRequest } from "@/lib/apiClient";

let hasUnread = false;
/** hasUnread가 누구의 것인지. 다른 계정으로 로그인하면 앞사람의 표시를 지운다. */
let owner: string | null = null;
/** 새로 묻거나 편지함을 받을 때마다 는다. 먼저 물어본 답이 늦게 와서 점을 되돌리는 일을 막는다. */
let revision = 0;
const listeners = new Set<() => void>();

/** 개개팅 화면이 편지함을 새로 받을 때마다 부른다. 편지를 읽으면 헤더의 점이 바로 사라진다. */
export function setUnreadLetter(next: boolean) {
  revision += 1;
  if (next === hasUnread) return;
  hasUnread = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 읽지 않은 편지가 있는지. 종 알림처럼 화면을 옮기거나 창으로 돌아올 때 다시 확인한다. */
export function useUnreadLetter(): boolean {
  const { session } = useMockSession();
  const userId = session?.userId ?? null;
  const pathname = usePathname();
  const value = useSyncExternalStore(subscribe, () => owner === userId && hasUnread, () => false);

  useEffect(() => {
    if (!userId) {
      owner = null;
      setUnreadLetter(false);
      return;
    }
    if (owner !== userId) {
      owner = userId;
      setUnreadLetter(false);
    }
    let ignore = false;
    async function check() {
      const request = ++revision;
      try {
        const next = await apiRequest<{ hasUnread: boolean }>("/api/penpals/unread", { cache: "no-store" });
        if (!ignore && request === revision && owner === userId) setUnreadLetter(next.hasUnread);
      } catch (cause) {
        console.error("새 편지가 있는지 확인하지 못했어요.", cause);
      }
    }
    void check();
    window.addEventListener("focus", check);
    return () => {
      ignore = true;
      window.removeEventListener("focus", check);
    };
  }, [userId, pathname]);

  return userId !== null && value;
}
