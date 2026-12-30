import type { AvailabilityInput, DayHours } from "./placeTypes";

export const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

/** 저장할 수 없으면 이유를 돌려준다. 서버의 BusinessHours와 같은 기준이다. */
export function hoursError(days: DayHours[]): string | undefined {
  if (days.length === 0) return "영업하는 요일을 하나 이상 골라 주세요.";
  for (const day of days) {
    const name = `${WEEKDAYS[day.weekday]}요일`;
    if (!day.open || !day.close) return `${name}의 여는 시간과 닫는 시간을 적어 주세요.`;
    if (day.open >= day.close) return `${name}은 닫는 시간이 여는 시간보다 늦어야 해요.`;
    let previousEnd = day.open;
    let hasOpenTime = false;
    for (const { start, end } of [...day.breaks].sort((a, b) => a.start.localeCompare(b.start))) {
      if (!start || !end) return `${name}의 쉬는 시간을 적거나 지워 주세요.`;
      if (start < previousEnd || start >= end || end > day.close) {
        return `${name}의 쉬는 시간은 영업시간 안에서 서로 겹치지 않아야 해요.`;
      }
      hasOpenTime ||= previousEnd < start;
      previousEnd = end;
    }
    if (!hasOpenTime && previousEnd === day.close) return `${name}은 쉬는 시간뿐이에요. 쉬는 날로 바꿔 주세요.`;
  }
}

/** 첫날과 마지막 날을 한국 시간의 하루 단위 기간으로 바꾼다. 마지막 날도 쉰다. */
export function toPeriod(firstDay: string, lastDay: string): Pick<AvailabilityInput, "startsAt" | "endsAt"> {
  const start = new Date(`${firstDay}T00:00:00+09:00`);
  const end = new Date(`${lastDay}T00:00:00+09:00`);
  end.setTime(end.getTime() + 24 * 60 * 60 * 1000);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

/** 예: "2027.2.6 ~ 2027.2.8". 하루면 날짜 하나만 적는다. */
export function periodText({ startsAt, endsAt }: Pick<AvailabilityInput, "startsAt" | "endsAt">): string {
  const format = (time: number) =>
    new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" })
      .format(time).replaceAll(" ", "").replace(/\.$/, "");
  const first = format(Date.parse(startsAt));
  const last = format(Date.parse(endsAt) - 1);
  return first === last ? first : `${first} ~ ${last}`;
}
