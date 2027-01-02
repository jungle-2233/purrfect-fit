import Link from "next/link";
import { useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { withParticle } from "@/lib/particle";
import { blockReason, dayText, greetingCounts, greetingText, labelOf, matchText, MEETING_SPOTS, paceText, seatsLeft, timeText, WEIGHT_LIMITS, weightRange } from "../text";
import type { Walk, WalkState } from "../types";
import { ErrorText, Facts, Intro, mainButton, Side, SmallLinks } from "./parts";

const card = "min-h-[76px] shrink-0 rounded-[22px] border-2 px-4 py-3 text-left transition hover:bg-white";

/** 모임 고르기: 아래에서 고르면 우리 아이와 견준 사실을 보여 준다. */
export function ListScreen({ dog, state, hasPast, error }: { dog: DogProfile; state: WalkState; hasPast: boolean; error: string | null }) {
  const { walks, temper } = state;
  const [pickedId, setPickedId] = useState<string | null>(null);
  const reasonOf = (walk: Walk) => (walk.role ? null : blockReason(walk, dog.weightKg, temper));
  // 처음에는 신청할 수 있는 모임을 먼저 보여 준다.
  const walk = walks.find(({ walkId }) => walkId === pickedId) ?? walks.find((other) => !reasonOf(other)) ?? walks[0];
  const reason = reasonOf(walk);
  const isHosting = walks.some(({ role }) => role === "host");

  return (
    <>
      <Intro title={matchText(walk, dog.weightKg)}>{walk.dogs.length > 0 ? greetingText(walk) : "신청하는 친구를 기다리고 있어요."}</Intro>
      <Side>
        <div>
          <h2 className="text-[20px] font-bold tracking-[-0.02em]">{dayText(walk.startsAt)} {timeText(walk.startsAt)}</h2>
          <p className="mt-1 text-[14px] text-foreground-muted">서울숲 {walk.confirmed ? labelOf(MEETING_SPOTS, walk.confirmed.meetingSpot) : "· 정확한 위치는 확정되면 보여요"}</p>
        </div>
        <Facts rows={[
          ...(walk.dogs.length > 0 ? [["체중", weightRange(walk)], ["반응", greetingCounts(walk)]] as [string, string][] : []),
          ["산책", paceText(walk)],
          ["참가 체중", labelOf(WEIGHT_LIMITS, walk.weightLimit)],
          ["입질·달려듦", walk.allowsReactive ? "받아요" : "받지 않아요"],
        ]} />
        <ErrorText>{error}</ErrorText>
        {walk.role ? (
          <Link href={`/walk?view=field&walkId=${walk.walkId}`} className={`${mainButton} lg:self-start`}>
            {walk.role === "host" ? "내가 연 모임 보기" : "확정된 모임 보기"}
          </Link>
        ) : reason ? (
          <p className="rounded-[22px] bg-warn-soft px-4 py-3 text-[14px] font-semibold leading-[1.5] text-warn">{reason}</p>
        ) : (
          <div className="flex items-center gap-3.5">
            <Link href={`/walk?view=apply&walkId=${walk.walkId}`} className={`${mainButton} max-lg:flex-1`}>{withParticle(dog.name, "과", "와")} 신청하기</Link>
            <span className="text-[14px] font-semibold text-brand">{seatsLeft(walk)}자리 남음</span>
          </div>
        )}
        <SmallLinks hasTemper={temper !== null} hasPast={hasPast} />
      </Side>
      <div role="group" aria-label="열린 산책 모임" className="flex min-w-0 gap-2 overflow-x-auto p-1 [grid-area:bottom] lg:justify-center-safe">
        {walks.map((other) => (
          <button key={other.walkId} type="button" aria-pressed={other === walk} onClick={() => setPickedId(other.walkId)}
            className={`${card} min-w-[200px] ${other === walk ? "border-brand bg-white" : "border-transparent bg-surface"}`}>
            <strong className="block text-[14px]">{dayText(other.startsAt)} {timeText(other.startsAt)}</strong>
            <span className="text-[13px] text-foreground-muted">
              {paceText(other)} · {other.role === "host" ? "내가 연 모임" : other.role ? "참가 확정" : `${seatsLeft(other)}자리 남음`}
            </span>
          </button>
        ))}
        {!isHosting && (
          <Link href="/walk?view=new" className={`${card} flex items-center border-transparent bg-surface px-6 text-[14px] font-bold text-brand`}>+ 모임 열기</Link>
        )}
      </div>
    </>
  );
}
