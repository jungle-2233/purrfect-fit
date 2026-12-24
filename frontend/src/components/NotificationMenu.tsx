"use client";

import { HeaderMenu } from "./HeaderMenu";
import { BellIcon } from "./icons";

// shortcut: 알림 기능이 없어 늘 비어 있다. 알림 API가 생기면 목록과 새 알림 표시를 넣는다.
export function NotificationMenu() {
  return (
    <HeaderMenu label="알림" button={<BellIcon className="size-[22px] text-brand" />}>
      {() => <p className="px-3 py-3 text-center text-foreground-muted">아직 새 알림이 없어요</p>}
    </HeaderMenu>
  );
}
