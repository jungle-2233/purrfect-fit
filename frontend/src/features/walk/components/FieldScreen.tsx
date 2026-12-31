import Link from "next/link";
import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import { dayText, GREETINGS, labelOf, MEETING_SPOTS, paceText, seatsLeft, timeText, weekdayText, WEIGHT_LIMITS } from "../text";
import type { ConfirmedWalk } from "../types";
import { NoticeForm, NoticeList } from "./Notices";
import { ErrorText, Facts, mainButton, Point, subButton } from "./parts";

const panel = "relative z-10 rounded-[28px] bg-white/90 text-foreground in-data-typing:invisible";
/** 무대 둘레의 자리. 가운데는 강아지가 서 있어 비운다. */
const SPOTS = ["left-0 top-0", "right-0 top-0", "left-0 bottom-0", "right-0 bottom-0"];

type Props = {
  walk: ConfirmedWalk;
  /** 3D 들판이 열렸는지. 열리면 친구들이 들판에 나와 있어 동그란 사진을 치운다. */
  isFieldOpen: boolean;
  isBusy: boolean;
  error: string | null;
  /** 모임장이 공지를 보낸다. 저장되면 onDone을 부른다. */
  onNotify: (body: string, onDone: () => void) => void;
  /** 참가자는 참가를, 모임장은 모임을 취소한다. */
  onCancel: () => void;
};

/**
 * 확정된 모임: 약속과 빈자리를 보여 준다. 함께 걸을 친구는 들판(WalkField)에 나와 있다. 누르는 곳이 아니면 들판이 눌리게 비워 둔다.
 * 휴대폰에서는 강아지가 가리지 않게 약속만 보이고, 공지와 나머지는 "모임 정보"를 누르면 펼쳐진다.
 */
export function FieldScreen({ walk, isFieldOpen, isBusy, error, onNotify, onCancel }: Props) {
  const { confirm, dialog } = useConfirm();
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const isHost = walk.role === "host";
  const { members, notices } = walk.confirmed;
  const place = `서울숲 ${labelOf(MEETING_SPOTS, walk.confirmed.meetingSpot)}`;
  const left = seatsLeft(walk);
  const cancelLabel = isHost ? "모임 취소하기" : "참가 취소하기";

  async function cancel() {
    const detail = isHost ? "참가자 모두에게 취소를 알려요." : "자리가 다시 열려요.";
    if (await confirm(isHost ? "모임을 취소할까요?" : "참가를 취소할까요?", cancelLabel, { detail, cancelLabel: "닫기", isDanger: true })) onCancel();
  }

  return (
    <>
      <section data-over-field className={`${panel} flex items-center gap-3 self-start px-5 py-4 [grid-area:intro] lg:justify-self-start lg:px-6 lg:py-5`}>
        <div className="flex-1">
          <h1 className="text-[20px] font-bold leading-[1.3] tracking-[-0.035em] lg:text-[28px]">
            {members.length === 0 ? "친구들을 기다려요!" : `${weekdayText(walk.startsAt)}에 같이 걸어요!`}
          </h1>
          <p className="mt-1 text-[14px] text-foreground-muted lg:text-[15px]">{dayText(walk.startsAt)} {timeText(walk.startsAt)} · {paceText(walk)}</p>
          {isFieldOpen && !isHost && left > 0 && <p className="mt-1 text-[14px] text-foreground-muted lg:text-[15px]">빈자리 {left}</p>}
        </div>
        <button type="button" aria-expanded={isInfoOpen} aria-controls="walk-info" onClick={() => setIsInfoOpen(!isInfoOpen)}
          className="min-h-11 shrink-0 rounded-full bg-brand-soft px-4 text-[14px] font-bold text-brand lg:hidden">
          {isInfoOpen ? "닫기" : notices.length > 0 ? "공지·정보" : "모임 정보"}
        </button>
      </section>
      {!isFieldOpen && <ul aria-label="함께 걷는 강아지" className="pointer-events-none relative z-10 [grid-area:stage] lg:my-auto lg:h-[360px]">
        {SPOTS.slice(0, walk.capacity - 1).map((spot, index) => {
          const member = members.at(index);
          return (
            <li key={spot} className={`absolute flex flex-col items-center gap-1 ${spot}`}>
              <span aria-hidden className={`grid size-[52px] place-items-center overflow-hidden rounded-full border-2 border-white ${member ? "bg-brand-soft text-brand" : "border-dashed bg-foreground/40 text-white"}`}>
                {!member ? "+" : member.imageUrl ? <AssetImage src={member.imageUrl} alt="" className="size-full object-cover" /> : <PawIcon className="w-6" />}
              </span>
              <span className="rounded-2xl bg-white/90 px-3 py-1 text-center text-[13px]">
                {member ? <><strong className="block">{member.name}</strong>{member.isHost ? "모임장" : labelOf(GREETINGS, member.walkGreeting)}</> : <strong>빈자리</strong>}
              </span>
            </li>
          );
        })}
      </ul>}
      <section id="walk-info" data-over-field
        className={`${panel} flex flex-col gap-4 p-6 lg:self-start max-lg:absolute max-lg:inset-0 max-lg:z-20 max-lg:overflow-y-auto max-lg:bg-white max-lg:[grid-area:2/1/4/2] lg:[grid-area:side] ${isInfoOpen ? "" : "max-lg:hidden"}`}>
        {isHost ? (
          <>
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.02em]">{left}자리 비어 있어요</h2>
              <p className="mt-1 text-[14px] leading-[1.5] text-foreground-muted">조건이 맞는 강아지가 신청하면 바로 확정되고 알림이 와요.</p>
            </div>
            <Facts rows={[["만남 위치", place], ["체중", labelOf(WEIGHT_LIMITS, walk.weightLimit)], ["입질·달려듦", walk.allowsReactive ? "받아요" : "받지 않아요"]]} />
            {notices.length > 0 && <NoticeList title="보낸 공지" notices={notices} />}
            <NoticeForm isBusy={isBusy} onNotify={onNotify} />
          </>
        ) : (
          <>
            <ul className="flex flex-col gap-4">
              <Point title={place}>확정된 참가자에게만 보여요</Point>
            </ul>
            <NoticeList title="모임장 공지" notices={notices} />
            <Link href="/pet-agent" className={mainButton}>산책 준비 같이 하기</Link>
            <Link href="/nearby" className={subButton}>산책 뒤 들를 근처 장소</Link>
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-center gap-6 text-[14px] font-semibold">
          <Link href="/walk" className="inline-flex min-h-11 items-center text-brand underline underline-offset-4">모임 목록</Link>
          <button type="button" disabled={isBusy} onClick={() => void cancel()} className="min-h-11 text-danger underline underline-offset-4">{cancelLabel}</button>
        </div>
      </section>
      {dialog}
    </>
  );
}
