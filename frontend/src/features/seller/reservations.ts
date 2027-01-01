import type { ReservationAction, SellerReservation } from "./reservationTypes";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const timeFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", month: "long", day: "numeric", weekday: "short" });

/** 한국 시간의 날짜. 예: "2027-01-02" */
export function dayOf(time: string | number): string {
  return new Date(new Date(time).getTime() + 9 * HOUR).toISOString().slice(0, 10);
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10);
}

/** 그날이 있는 주의 월요일부터 일요일까지 */
export function weekOf(day: string): string[] {
  const monday = addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** 예: "1월 2일 (토)" */
export const dayText = (day: string) => dayFormat.format(Date.parse(day));
/** 예: "오전 11:00" */
export const timeText = (time: string) => timeFormat.format(Date.parse(time));
export const priceText = (price: number) => `${price.toLocaleString("ko-KR")}원`;

/** 예: "1월 2일 (토) 오전 11:00 ~ 오후 1:00" */
export function stayText({ startAt, endAt }: Pick<SellerReservation, "startAt" | "endAt">): string {
  const lastDay = dayOf(endAt);
  const end = lastDay === dayOf(startAt) ? timeText(endAt) : `${dayText(lastDay)} ${timeText(endAt)}`;
  return `${dayText(dayOf(startAt))} ${timeText(startAt)} ~ ${end}`;
}

/** 일정에서 앞에 적는 시각. 호텔은 들어오는 날과 나가는 날에만 시각을 적는다. */
export function slotText({ serviceType, startAt, endAt }: SellerReservation, day: string): string {
  if (serviceType === "grooming") return timeText(startAt);
  if (day === dayOf(startAt)) return `입실 ${timeText(startAt)}`;
  return day === dayOf(endAt) ? `퇴실 ${timeText(endAt)}` : "숙박 중";
}

/** 아직 답할 수 있는 신청인지. 기한이 지난 신청은 서버가 자동으로 취소한다. */
function isWaiting({ status, approvalExpiresAt }: SellerReservation, now: number): boolean {
  return status === "pending" && approvalExpiresAt !== null && now < Date.parse(approvalExpiresAt);
}

/** 지금 할 수 있는 처리. 서버의 change_status와 같은 기준이다. */
export function actionsOf(reservation: SellerReservation, now: number): ReservationAction[] {
  if (isWaiting(reservation, now)) return ["rejected", "confirmed"];
  if (reservation.status !== "confirmed") return [];
  if (now < Date.parse(reservation.startAt)) return ["canceled"];
  return now < Date.parse(reservation.endAt) ? ["no_show"] : ["no_show", "completed"];
}

/** 이용이 끝났는데 완료나 노쇼로 처리하지 않은 예약 */
export function isOverdue({ status, endAt }: SellerReservation, now: number): boolean {
  return status === "confirmed" && now >= Date.parse(endAt);
}

export function statusOf(reservation: SellerReservation, now: number): { tone: "safe" | "warn" | "danger" | "neutral"; label: string } {
  switch (reservation.status) {
    case "pending":
      return isWaiting(reservation, now) ? { tone: "warn", label: "수락 대기" } : { tone: "neutral", label: "기한 지남" };
    case "confirmed":
      if (isOverdue(reservation, now)) return { tone: "warn", label: "처리 필요" };
      return { tone: "safe", label: now < Date.parse(reservation.startAt) ? "확정" : "이용 중" };
    case "completed":
      return { tone: "neutral", label: "이용 완료" };
    case "no_show":
      return { tone: "danger", label: "노쇼" };
    case "rejected":
      return { tone: "neutral", label: "거절" };
    case "canceled":
      return { tone: "neutral", label: "취소" };
  }
}

/** 답을 기다리는 신청. 기한이 가까운 것부터. */
export function waitingOf(reservations: SellerReservation[], now: number): SellerReservation[] {
  return reservations
    .filter((one) => isWaiting(one, now))
    .sort((a, b) => Date.parse(a.approvalExpiresAt!) - Date.parse(b.approvalExpiresAt!));
}

/** 그날 이용하는 예약. 호텔은 머무는 날마다 나온다. 취소·거절된 예약은 canceled에 따로 둔다. */
export function scheduleOf(reservations: SellerReservation[], day: string) {
  const all = reservations
    .filter(({ startAt, endAt }) => dayOf(startAt) <= day && day <= dayOf(endAt))
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const isCanceled = ({ status }: SellerReservation) => status === "canceled" || status === "rejected";
  return { active: all.filter((one) => !isCanceled(one)), canceled: all.filter(isCanceled) };
}

/** 예: "3시간 안에 답해 주세요", "내일 오전 10:20까지" */
export function deadlineText(expiresAt: string, now: number): { text: string; isSoon: boolean } {
  const left = Date.parse(expiresAt) - now;
  if (left < HOUR) return { text: `${Math.max(1, Math.floor(left / MINUTE))}분 안에 답해 주세요`, isSoon: true };
  if (left < 6 * HOUR) return { text: `${Math.floor(left / HOUR)}시간 안에 답해 주세요`, isSoon: true };
  return { text: `${dayOf(expiresAt) === dayOf(now) ? "오늘" : "내일"} ${timeText(expiresAt)}까지`, isSoon: false };
}
