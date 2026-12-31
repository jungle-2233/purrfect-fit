export type Kind = "grooming" | "hotel";
export const states = {
  confirmed: { title: "예약 확정", message: "예약이 확정됐어요.", tone: "bg-safe-soft text-safe" },
  rejected: { title: "예약 거절", message: "예약 신청이 거절됐어요.", tone: "bg-danger-soft text-danger" },
  seller: { title: "업체 취소", message: "업체에서 예약을 취소했어요.", tone: "bg-danger-soft text-danger" },
  expired: { title: "기한 만료", message: "승인 기한이 지나 자동 취소됐어요.", tone: "bg-warn-soft text-warn" },
  pending: { title: "승인 대기", message: "업체의 답변을 기다리고 있어요.", tone: "bg-warn-soft text-warn" },
  completed: { title: "이용 완료", message: "이용을 마쳤어요.", tone: "bg-safe-soft text-safe" },
  no_show: { title: "미방문", message: "예약한 날짜에 방문하지 않았어요.", tone: "bg-surface-muted text-foreground-muted" },
  user: { title: "보호자 취소", message: "직접 취소한 예약이에요.", tone: "bg-surface-muted text-foreground-muted" },
  withdrawn: { title: "신청 철회", message: "승인 전에 신청을 철회했어요.", tone: "bg-surface-muted text-foreground-muted" },
};
export type State = keyof typeof states;
export type Booking = {
  id: string; kind: Kind; stage: State; start: string; end: string;
  ago?: string; reason?: string; deadline?: string;
};
export type Venue = {
  name: string; label: string; service: string; price: string;
  write: string; key: string;
};
export type Venues = Record<Kind, Venue>;

// 미리보기에서만 쓰는 고정 시나리오. 실제 예약 상태나 알림 이벤트를 생성하지 않는다.
function example(kind: Kind, stage: State, date: string, ago?: string, reason?: string): Booking {
  const hotel = kind === "hotel";
  const [year, month, day] = date.split(".").map(Number);
  const checkout = new Date(Date.UTC(year, month - 1, day + 2)).toISOString().slice(0,10).replaceAll("-", ".");
  return {
    id: kind + "-" + stage, kind, stage, ago, reason,
    start: date + (hotel ? " 15:00" : " 14:00"),
    end: hotel ? checkout + " 12:00" : date + " 16:00",
    deadline: stage === "pending" ? (hotel ? "2027.01.01 11:00" : "2027.01.01 10:30") : undefined,
  };
}
export const examples = [
  example("grooming", "confirmed", "2027.01.09", "방금 전"),
  example("hotel", "confirmed", "2027.01.15", "12분 전"),
  example("hotel", "rejected", "2027.01.07", "35분 전", "원하신 기간에 스탠다드룸이 모두 예약됐어요."),
  example("grooming", "seller", "2027.01.05", "1시간 전", "담당 미용사의 건강 문제로 당일 영업을 쉬게 됐어요."),
  example("hotel", "expired", "2027.01.11", "2시간 전", "기한 안에 업체의 답변이 없어 신청이 자동으로 취소됐어요."),
  example("grooming", "rejected", "2027.01.04", "어제", "해당 시간에 전체 미용을 진행할 수 있는 선생님이 없어요."),
  example("hotel", "seller", "2027.01.20", "어제", "객실 난방 설비 점검으로 예정된 날짜에 입실이 어려워요."),
  example("grooming", "expired", "2027.01.03", "2일 전", "기한 안에 업체의 답변이 없어 신청이 자동으로 취소됐어요."),
  example("grooming", "pending", "2027.01.22"),
  example("hotel", "pending", "2027.01.25"),
  example("grooming", "completed", "2026.12.28"),
  example("hotel", "completed", "2026.12.23"),
  example("grooming", "no_show", "2026.12.17"),
  example("hotel", "no_show", "2026.12.13"),
];
export function action(stage: State, reviewed: boolean) {
  if (stage === "completed") return reviewed ? "내 후기 보기" : "후기 작성";
  if (stage === "pending") return "신청 철회";
  if (stage === "confirmed") return "예약 취소";
  return null;
}

export type Changes = { read: string[]; canceled: string[] };
export const fresh: Changes = { read: [], canceled: [] };
export function updateBooking(row: Booking, changes: Changes): Booking {
  if (!changes.canceled.includes(row.id)) return row;
  if (row.stage === "confirmed") return { ...row, stage: "user" };
  if (row.stage === "pending") return { ...row, stage: "withdrawn", deadline: undefined };
  return row;
}
export function schedule(row: Booking) {
  return row.kind === "hotel" ? row.start.slice(5,10) + " – " + row.end.slice(5,10) + " · 2박"
    : row.start.slice(5) + " – " + row.end.slice(-5);
}
export const home = "/preview/reservations";
export function destination(history: boolean, kind: string, id?: string) {
  const query = new URLSearchParams({ view: history ? "history" : "alerts", kind });
  if (id) query.set("booking", id);
  return home + "?" + query;
}
