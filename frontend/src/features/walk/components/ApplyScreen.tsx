import Link from "next/link";
import { useState } from "react";
import { PawCheckbox } from "@/components/PawCheckbox";
import { blockReason, dayText, paceText, timeText, weekdayText } from "../text";
import type { Temper, Walk } from "../types";
import { buttonRow, ErrorText, Intro, mainButton, Point, Side, subButton } from "./parts";

type Props = { walk: Walk; weightKg: number | null; temper: Temper; isBusy: boolean; error: string | null; onJoin: () => void };

/** 신청하기 전에 공개되는 정보와 지킬 것을 확인한다. 방금 적은 성향 때문에 갈 수 없게 됐으면 까닭을 보여 준다. */
export function ApplyScreen({ walk, weightKg, temper, isBusy, error, onJoin }: Props) {
  const [isAdult, setIsAdult] = useState(false);
  const reason = blockReason(walk, weightKg, temper);
  if (reason) {
    return (
      <>
        <Intro title="이 모임에는 갈 수 없어요.">{reason}</Intro>
        <Side><Link href="/walk" className={`${mainButton} lg:self-start`}>다른 모임 보기</Link></Side>
      </>
    );
  }
  return (
    <>
      <Intro title={`${weekdayText(walk.startsAt)} 산책, 저랑 같이 갈까요?`}>조건이 맞아서 신청하면 바로 확정돼요. 시작 전까지 취소할 수 있어요.</Intro>
      <Side>
        <ul className="flex flex-col gap-4">
          <Point title={`${dayText(walk.startsAt)} ${timeText(walk.startsAt)}`}>서울숲에서 {paceText(walk)}</Point>
          <Point title={`입질 경험이 있거나 달려드는 강아지${walk.allowsReactive ? "도 올 수 있어요" : "는 받지 않아요"}`}>보호자가 직접 적은 성향이에요. 모른다고 적은 강아지도 올 수 있어요</Point>
          <Point title="참가자에게 제 정보를 보여줘요">이름, 사진, 체중대, 산책 성향</Point>
          <Point title="목줄은 2m 이내로 잡아 주세요">발정 중이거나 아픈 날에는 쉬어 주세요</Point>
        </ul>
        <PawCheckbox checked={isAdult} onChange={setIsAdult} disabled={isBusy} label="만 19세 이상이에요" labelClassName="min-h-[52px] rounded-[22px] bg-surface px-4 text-[15px] font-semibold text-foreground" />
        <ErrorText>{error}</ErrorText>
        <div className={buttonRow}>
          <button type="button" disabled={!isAdult || isBusy} onClick={onJoin} className={mainButton}>{isBusy ? "신청하는 중" : "신청할게요"}</button>
          <Link href="/walk" className={subButton}>닫기</Link>
        </div>
      </Side>
    </>
  );
}
