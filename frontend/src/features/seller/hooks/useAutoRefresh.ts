import { useEffect } from "react";

/** 새로 온 것과 지난 기한이 보이게, 화면을 보는 동안 1분마다 다시 불러온다. */
export function useAutoRefresh(isOn: boolean, reload: () => Promise<void>) {
  useEffect(() => {
    if (!isOn) return;
    const refresh = () => {
      if (!document.hidden) void reload();
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isOn, reload]);
}
