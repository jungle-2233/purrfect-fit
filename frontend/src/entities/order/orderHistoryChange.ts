const prefix = "pawfit-order-history-change:";
const event = "pawfit-order-history-change";

/** 주문 데이터는 저장하지 않고 같은 브라우저의 다른 탭에 갱신 신호만 보낸다. */
export function notifyOrderHistoryChange(userId: string, orderId: string) {
  if (typeof window === "undefined") return;
  const key = prefix + userId;
  try {
    if (localStorage.getItem(key) === orderId) return;
    localStorage.setItem(key, orderId);
  } catch {
    // 저장소를 쓸 수 없는 때에도 이 탭의 조회는 갱신한다.
  }
  window.dispatchEvent(new CustomEvent<string>(event, { detail: userId }));
}

export function subscribeOrderHistoryChange(notify: (userId: string) => void) {
  window.addEventListener(event, (change) => notify((change as CustomEvent<string>).detail));
  window.addEventListener("storage", (change) => {
    if (change.key?.startsWith(prefix) && change.newValue) notify(change.key.slice(prefix.length));
  });
}
