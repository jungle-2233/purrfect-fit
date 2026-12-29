import { numberError } from "@/lib/numberError";

/** 실측값과 잰 날짜의 오류. 날짜를 모르면 재측정한 것으로 볼 수 없어 꼭 받는다. */
export function checkMeasure(value: string, date: string, today: string, label: string): { value?: string; date?: string } {
  return {
    value: value.trim() ? numberError(value, `${label}는`) : "잰 값을 입력해 주세요.",
    date: !date ? "잰 날짜를 골라 주세요." : date > today ? "오늘보다 뒤의 날짜는 넣을 수 없어요." : undefined,
  };
}
