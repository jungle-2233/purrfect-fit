import { useCallback, useEffect } from "react";
import { NOTICE_OPENED } from "@/components/notifications/inbox";
import { fetchMyConsults } from "../api";
import { useList } from "./useList";

/** 수의사에게 보낸 내 상담. 답변 알림을 누르면 이미 상담을 보고 있어도 새로 불러온다. */
export function useMyConsults(needsLogin: boolean) {
  const consults = useList(useCallback(async () => (needsLogin ? [] : fetchMyConsults()), [needsLogin]));
  const { setItems } = consults;

  useEffect(() => {
    const reload = () => {
      fetchMyConsults().then(setItems).catch((error: unknown) => console.error("상담을 새로 불러오지 못했어요.", error));
    };
    window.addEventListener(NOTICE_OPENED, reload);
    return () => window.removeEventListener(NOTICE_OPENED, reload);
  }, [setItems]);

  return consults;
}
