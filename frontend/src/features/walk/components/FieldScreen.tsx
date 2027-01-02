import Link from "next/link";
import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import { useFieldKeys } from "../hooks/useFieldKeys";
import { dayText, GREETINGS, labelOf, MEETING_SPOTS, paceText, seatsLeft, timeText, weekdayText, WEIGHT_LIMITS } from "../text";
import type { ConfirmedWalk } from "../types";
import { Closet } from "./Closet";
import { Fold } from "./Fold";
import { Friends, type FriendActions } from "./Friends";
import { NoticeForm, NoticeList } from "./Notices";
import { ErrorText, Facts, mainButton, Point, subButton } from "./parts";

const small = "min-h-11! text-[14px]";
/** 무대 둘레의 자리. 가운데는 강아지가 서 있어 비운다. */
const SPOTS = ["left-0 top-0", "right-0 top-0", "left-0 bottom-0", "right-0 bottom-0"];

type Props = FriendActions & {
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
 * 확정된 모임의 약속과 공지, 샀던 옷. 함께 걸을 친구는 들판(WalkField)에 나와 있어서, 강아지가 가리지 않게 접어 두고 누르면 아래로 펼쳐진다.
 */
export function FieldScreen({ walk, isFieldOpen, isBusy, error, onNotify, onCancel, onBlock, onReport }: Props) {
  const { confirm, dialog } = useConfirm();
  const [opened, setOpened] = useState<"info" | "closet" | null>(null); // 강아지가 가리지 않게 한 번에 하나만 펼친다
  const isHost = walk.role === "host";
  const { members, notices } = walk.confirmed;
  const place = `서울숲 ${labelOf(MEETING_SPOTS, walk.confirmed.meetingSpot)}`;
  const left = seatsLeft(walk);
  const cancelLabel = isHost ? "모임 취소하기" : "참가 취소하기";
  const prepare = <Link href={`/pet-agent?walkId=${walk.walkId}`} className={`${mainButton} ${small}`}>산책 준비 같이 하기</Link>;

  const toggle = (name: "info" | "closet") => setOpened(opened === name ? null : name);
  useFieldKeys({
    KeyC: () => {
      if (document.pointerLockElement) document.exitPointerLock(); // 옷을 누를 수 있게 커서를 돌려준다
      toggle("closet");
    },
    ...(opened && { Escape: () => setOpened(null) }),
  });

  async function cancel() {
    const detail = isHost ? "참가자 모두에게 취소를 알려요." : "자리가 다시 열려요.";
    if (await confirm(isHost ? "모임을 취소할까요?" : "참가를 취소할까요?", cancelLabel, { detail, cancelLabel: "닫기", isDanger: true })) onCancel();
  }

  return (
    <>
      <div className="relative z-20 flex gap-2 self-start [grid-area:intro] in-data-typing:invisible lg:fixed lg:top-[92px] lg:right-6">
        <Fold heading="h1" title={members.length === 0 ? "친구들을 기다려요!" : `${weekdayText(walk.startsAt)}에 같이 걸어요!`} note={`${dayText(walk.startsAt)} ${timeText(walk.startsAt)}`}
          badge={notices.length > 0 && <span className="shrink-0 rounded-full bg-brand-soft px-2 text-[12px] font-bold text-brand">공지 {notices.length}</span>}
          isOpen={opened === "info"} onToggle={() => toggle("info")} className="min-w-0 flex-1 lg:w-[280px] lg:flex-none" panelClassName="lg:right-auto lg:w-[280px]">
          <div className="flex flex-col gap-4">
            {isHost ? (
              <>
                <div>
                  <h2 className="text-[16px] font-bold">{left}자리 비어 있어요</h2>
                  <p className="text-[13px] text-foreground-muted">조건이 맞는 강아지가 신청하면 바로 확정되고 알림이 와요.</p>
                </div>
                <Facts rows={[["만남 위치", place], ["걷기", paceText(walk)], ["체중", labelOf(WEIGHT_LIMITS, walk.weightLimit)], ["입질·달려듦", walk.allowsReactive ? "받아요" : "받지 않아요"]]} />
                {notices.length > 0 && <NoticeList title="보낸 공지" notices={notices} />}
                <NoticeForm isBusy={isBusy} onNotify={onNotify} />
                {prepare}
              </>
            ) : (
              <>
                <ul className="flex flex-col gap-4">
                  <Point title={place}>{paceText(walk)}{left > 0 && ` · 빈자리 ${left}`}<br />만나는 곳은 확정된 참가자에게만 보여요</Point>
                </ul>
                <NoticeList title="모임장 공지" notices={notices} />
                {prepare}
                <Link href="/nearby" className={`${subButton} ${small} bg-surface-muted`}>산책 뒤 들를 근처 장소</Link>
              </>
            )}
            <Friends walk={walk} isBusy={isBusy} onBlock={onBlock} onReport={onReport} onCancel={onCancel} />
            <ErrorText>{error}</ErrorText>
            <div className="flex justify-center gap-6 text-[14px] font-semibold">
              <Link href="/walk" className="inline-flex min-h-11 items-center text-brand underline underline-offset-4">모임 목록</Link>
              <button type="button" disabled={isBusy} onClick={() => void cancel()} className="min-h-11 text-danger underline underline-offset-4">{cancelLabel}</button>
            </div>
          </div>
        </Fold>
        <Fold title="샀던 옷" letter="C" isOpen={opened === "closet"} onToggle={() => toggle("closet")} className="shrink-0" panelClassName="lg:left-auto lg:w-[320px]">
          {opened === "closet" && <Closet />}
        </Fold>
      </div>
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
      {dialog}
    </>
  );
}
