import Link from "next/link";
import { useState } from "react";
import { PawCheckbox } from "@/components/PawCheckbox";
import { blockReason, dayOptions, labelOf, MEETING_SPOTS, MINUTES, PACES, paceText, startError, startOf, timeText, weekdayText, WEIGHT_LIMITS } from "../text";
import type { Temper, WalkPlan } from "../types";
import { Choices } from "./Choices";
import { buttonRow, ErrorText, Intro, mainButton, subButton } from "./parts";

const TIMES = [{ value: "10:30", label: "오전 10:30" }, { value: "14:00", label: "오후 2:00" }, { value: "16:00", label: "오후 4:00" }];
const SIZES = [2, 3, 4, 5].map((size) => ({ value: size, label: `${size}마리` }));
const ALLOWS = [{ value: "no", label: "받지 않아요" }, { value: "yes", label: "받아요" }];

type Props = { weightKg: number | null; temper: Temper; isBusy: boolean; error: string | null; onOpen: (plan: WalkPlan) => void };

/** 모임 열기. 고른 조건을 강아지의 말로 바로 보여 준다. 속도와 시간은 저장한 성향으로 시작한다. */
export function CreateScreen({ weightKg, temper, isBusy, error, onOpen }: Props) {
  const [now] = useState(() => new Date());
  const [daysLater, setDaysLater] = useState(1);
  const [time, setTime] = useState("14:00");
  const [draft, setDraft] = useState<Omit<WalkPlan, "startsAt">>({
    meetingSpot: "visitor_center", pace: temper.walkPace, minutes: temper.walkMinutes, capacity: 5, weightLimit: "any", allowsReactive: false,
  });
  const [isAdult, setIsAdult] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (next: Partial<typeof draft>) => setDraft({ ...draft, ...next });
  const startsAt = startOf(now, daysLater, time);
  const friends = draft.weightLimit === "any" ? "체중은 상관없어요." : `${labelOf(WEIGHT_LIMITS, draft.weightLimit)} 만날래요.`;

  function open() {
    // 화면을 열어 둔 사이 시간이 지났을 수 있다. 모임장의 강아지도 자기가 정한 조건에 맞아야 한다
    const wrong = startError(startsAt, new Date()) ?? blockReason({ ...draft, dogs: [], role: null }, weightKg, temper);
    setProblem(wrong);
    if (!wrong) onOpen({ ...draft, startsAt });
  }

  return (
    <>
      <Intro title={`${weekdayText(startsAt)} ${timeText(startsAt)}에 ${paceText(draft)} 걸을래요.`}>저까지 {draft.capacity}마리, {friends}</Intro>
      <section className="grid min-w-0 content-center gap-x-8 gap-y-5 [grid-area:side] lg:grid-cols-2">
        <div className="lg:col-span-2">
          <Choices label="날짜" hint="7일 뒤까지 열 수 있어요" options={dayOptions(now)} value={daysLater} onChange={setDaysLater} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Choices label="시작 시간" options={TIMES} value={time} onChange={setTime} />
          <label className="flex min-h-11 items-center gap-2 text-[14px] text-foreground-muted">
            직접 고르기
            <input type="time" value={time} onChange={(event) => event.target.value && setTime(event.target.value)} className="min-h-11 rounded-full bg-surface px-4 text-[16px] font-semibold text-brand" />
          </label>
        </div>
        <Choices label="서울숲 만남 위치" hint="확정된 참가자에게만 보여요" options={MEETING_SPOTS} value={draft.meetingSpot} onChange={(meetingSpot) => change({ meetingSpot })} />
        <Choices label="산책 속도" options={PACES} value={draft.pace} onChange={(pace) => change({ pace })} />
        <Choices label="산책 시간" options={MINUTES} value={draft.minutes} onChange={(minutes) => change({ minutes })} />
        <Choices label="함께할 강아지 수" hint="우리 아이를 포함한 수예요" options={SIZES} value={draft.capacity} onChange={(capacity) => change({ capacity })} />
        <Choices label="참가할 수 있는 체중" options={WEIGHT_LIMITS} value={draft.weightLimit} onChange={(weightLimit) => change({ weightLimit })} />
        <Choices label="입질 경험이 있거나 달려드는 강아지" hint="받으면 모임에 표시해요" options={ALLOWS} value={draft.allowsReactive ? "yes" : "no"} onChange={(value) => change({ allowsReactive: value === "yes" })} />
        <div className="flex flex-col gap-3 self-end">
          <PawCheckbox checked={isAdult} onChange={setIsAdult} disabled={isBusy} label="만 19세 이상이에요" labelClassName="min-h-11 text-[15px] font-semibold text-foreground" />
          <ErrorText>{problem ?? error}</ErrorText>
          <div className={buttonRow}>
            <button type="button" disabled={!isAdult || isBusy} onClick={open} className={mainButton}>{isBusy ? "여는 중" : "모임 열기"}</button>
            <Link href="/walk" className={subButton}>닫기</Link>
          </div>
        </div>
      </section>
    </>
  );
}
