"use client";

import { useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import { useToast } from "@/components/useToast";
import { updatePlace } from "../../placeApi";
import { hoursError, WEEKDAYS } from "../../placeHours";
import type { BreakTime, DayHours, SellerPlace } from "../../placeTypes";
import { InputField, primaryButton, textButton } from "./fields";
import { useSave } from "./useSave";

const FIRST_DAY: Omit<DayHours, "weekday"> = { open: "10:00", close: "19:00", breaks: [] };

type Props = { place: SellerPlace; setPlace: (place: SellerPlace) => void };

export function HoursForm({ place, setPlace }: Props) {
  const [days, setDays] = useState<DayHours[]>(place.businessHours?.hours ?? []);
  const { isSaving, error, setError, save } = useSave();
  const { toast, showToast } = useToast();

  function toggle(weekday: number) {
    if (days.some((day) => day.weekday === weekday)) return setDays(days.filter((day) => day.weekday !== weekday));
    // 요일마다 다시 적지 않게 바로 앞 영업일의 시간을 채워 둔다
    const previous = days.findLast((day) => day.weekday < weekday) ?? days[0] ?? FIRST_DAY;
    setDays([...days, { ...previous, weekday }].sort((a, b) => a.weekday - b.weekday));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const problem = hoursError(days);
    if (problem) return setError(problem);
    save(async () => {
      setPlace(await updatePlace(place.placeId, { businessHours: { hours: days } }));
      showToast("영업시간을 저장했어요");
    });
  }

  return (
    <Card title="영업시간">
      <form onSubmit={submit} className="grid gap-4">
        <ul className="grid divide-y divide-(--line)">
          {WEEKDAYS.map((name, weekday) => {
            const day = days.find((one) => one.weekday === weekday);
            return (
              <li key={name} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-2.5">
                <label className="flex min-h-11 w-28 cursor-pointer items-center gap-2 text-sm font-bold">
                  <RoundCheckbox checked={Boolean(day)} onChange={() => toggle(weekday)} />
                  {name}요일
                </label>
                {day ? (
                  <DayTimes name={`${name}요일`} day={day} onChange={(next) => setDays(days.map((one) => (one === day ? next : one)))} />
                ) : (
                  <span className="flex min-h-11 items-center text-sm text-(--sub)">쉬는 날</span>
                )}
              </li>
            );
          })}
        </ul>
        <ErrorText id="place-hours-error">{error}</ErrorText>
        <div><button type="submit" disabled={isSaving} className={primaryButton}>{isSaving ? "저장하는 중" : "저장"}</button></div>
      </form>
      {toast}
    </Card>
  );
}

function DayTimes({ name, day, onChange }: { name: string; day: DayHours; onChange: (day: DayHours) => void }) {
  const setBreak = (index: number, values: Partial<BreakTime>) =>
    onChange({ ...day, breaks: day.breaks.map((rest, one) => (one === index ? { ...rest, ...values } : rest)) });

  return (
    <div className="grid flex-1 gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <InputField hideLabel label={`${name} 여는 시간`} type="time" value={day.open} onChange={(event) => onChange({ ...day, open: event.target.value })} />
        ~
        <InputField hideLabel label={`${name} 닫는 시간`} type="time" value={day.close} onChange={(event) => onChange({ ...day, close: event.target.value })} />
        <button type="button" aria-label={`${name} 쉬는 시간 추가`} className={`${textButton} hover:text-(--brand)`}
          onClick={() => onChange({ ...day, breaks: [...day.breaks, { start: "", end: "" }] })}>
          + 쉬는 시간
        </button>
      </div>
      {day.breaks.map((rest, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-(--sub)">쉬는 시간</span>
          <InputField hideLabel label={`${name} 쉬는 시간 시작`} type="time" value={rest.start} onChange={(event) => setBreak(index, { start: event.target.value })} />
          ~
          <InputField hideLabel label={`${name} 쉬는 시간 끝`} type="time" value={rest.end} onChange={(event) => setBreak(index, { end: event.target.value })} />
          <button type="button" aria-label={`${name} 쉬는 시간 지우기`} className={textButton}
            onClick={() => onChange({ ...day, breaks: day.breaks.filter((_, one) => one !== index) })}>
            지우기
          </button>
        </div>
      ))}
    </div>
  );
}
