import { addDays, dayOf } from "./reservations";
import type { DelayReason, SellerOrder } from "./ordersTypes";

const MAX_DELAY_DAYS = 90;

export const DELAY_REASONS: { value: DelayReason; label: string; text: string }[] = [
  { value: "restock", label: "입고 지연", text: "상품 입고가 미뤄져" },
  { value: "busy", label: "주문 몰림", text: "주문이 몰려" },
  { value: "carrier", label: "택배사 사정", text: "택배사 사정으로" },
];

/** 아직 보내지 않은 상품 */
export const waitingItems = ({ items }: Pick<SellerOrder, "items">) => items.filter(({ status }) => status === "new" || status === "preparing");

/** "2027-01-08" → "1월 8일" */
export function shortDay(day: string): string {
  const [, month, date] = day.split("-");
  return `${Number(month)}월 ${Number(date)}일`;
}

/** 고를 수 있는 발송 예정일. 한국 날짜로 오늘부터 90일 뒤까지 */
export function shipDateRange(now: number): { min: string; max: string } {
  const min = dayOf(now);
  return { min, max: addDays(min, MAX_DELAY_DAYS) };
}

/** 구매자가 받을 알림 미리 보기. 서버(orders_service.py의 notify_delay)와 같은 문구여야 한다. */
export function delayMessage(order: Pick<SellerOrder, "items">, reason: DelayReason, day: string): string {
  const waiting = waitingItems(order);
  const name = `${waiting[0]?.name ?? ""}${waiting.length > 1 ? ` 외 ${waiting.length - 1}건` : ""}`;
  const because = DELAY_REASONS.find(({ value }) => value === reason)?.text;
  return `${because} '${name}' 발송이 늦어지고 있어요. ${day ? shortDay(day) : "○월 ○일"}에 보낼 예정이에요. 기다리게 해서 죄송해요.`;
}
