"use client";

import { HeaderMenu } from "./HeaderMenu";
import { BellIcon } from "./icons";

// shortcut: 알림 기능이 없어 늘 비어 있다. 알림 API가 생기면 목록과 새 알림 표시를 넣는다.
/** isText: 글자 메뉴 헤더의 다른 버튼과 누르는 칸을 맞춘다. */
export function NotificationMenu({ isText = false }) {
  const icon = <BellIcon className="size-[22px] text-brand" />;
  return (
    <HeaderMenu label="알림" button={isText ? <span className="grid size-11 place-items-center rounded-full hover:bg-white/60">{icon}</span> : icon}>
      {() => <p className="px-3 py-3 text-center text-foreground-muted">아직 새 알림이 없어요</p>}
    </HeaderMenu>
  );
}
