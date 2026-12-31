export const NOTICE_OPENED = "notification:opened";

export interface Notice {
  id: string;
  type: string;
  message: string;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

/** 알림을 눌러 그 화면으로 갈 때 window에 보내는 이벤트. 이미 열려 있는 화면은 주소가 같아 이것으로 안다. */
export const NOTICE_OPENED = "purrfect:notice-opened";

export type Inbox = { items: Notice[]; unreadCount: number; page: number; hasMore: boolean };

export function applyRead(inbox: Inbox, updated: Notice): Inbox {
  if (!updated.readAt || !inbox.items.some((n) => n.id === updated.id && !n.readAt)) return inbox;
  return {
    ...inbox,
    items: inbox.items.map((n) => n.id === updated.id ? updated : n),
    unreadCount: Math.max(0, inbox.unreadCount - 1),
  };
}

export function noticeSource(type: string) {
  if (type.startsWith("penpal_")) return "개개팅";
  if (type.startsWith("reservation_")) return "예약";
  if (type.startsWith("product_")) return "상품";
  if (type.startsWith("walk_")) return "산책 모임";
  return "알림";
}

export function elapsed(date: string, now: number) {
  const minutes = Math.floor((now - Date.parse(date)) / 60000);
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "방금 전";
  if (minutes < 60) return minutes + "분 전";
  if (minutes < 1440) return Math.floor(minutes / 60) + "시간 전";
  return Math.floor(minutes / 1440) + "일 전";
}

export function internalLink(link: string | null) {
  if (!link?.startsWith("/") || link.startsWith("//") || /[\\\s]/.test(link)) return null;
  return link;
}
