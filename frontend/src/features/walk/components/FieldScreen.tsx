import Link from "next/link";
import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { PawIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import { dayText, GREETINGS, labelOf, paceText, seatsLeft, timeText, weekdayText, WEIGHT_LIMITS } from "../text";
import type { Walk } from "../types";
import { ErrorText, Facts, mainButton, Point, subButton } from "./parts";

const panel = "relative z-10 rounded-[28px] bg-white/90 text-foreground";
/** 무대 둘레의 자리. 가운데는 강아지가 서 있어 비운다. */
const SPOTS = ["left-0 top-0", "right-0 top-0", "left-0 bottom-0", "right-0 bottom-0"];

type Props = {
  walk: Walk & { confirmed: NonNullable<Walk["confirmed"]> };
  isBusy: boolean;
  error: string | null;
  /** 참가자는 참가를, 모임장은 모임을 취소한다. */
  onCancel: () => void;
  onNotify: (notice: string, onDone: () => void) => void;
};

/** 확정된 모임: 들판에 함께 걸을 친구와 빈자리를 보여 준다. 누르는 곳이 아니면 들판이 눌리게 비워 둔다. */
export function FieldScreen({ walk, isBusy, error, onCancel, onNotify }: Props) {
  const { confirm, dialog } = useConfirm();
  const isHost = walk.role === "host";
  const { members, place, notice } = walk.confirmed;
  const left = seatsLeft(walk);
  const cancelLabel = isHost ? "모임 취소하기" : "참가 취소하기";

  async function cancel() {
    const detail = isHost ? "참가자 모두에게 취소를 알려요." : "자리가 다시 열려요.";
    if (await confirm(isHost ? "모임을 취소할까요?" : "참가를 취소할까요?", cancelLabel, { detail, cancelLabel: "닫기", isDanger: true })) onCancel();
  }

  return (
    <>
      <section className={`${panel} self-start justify-self-start px-6 py-5 [grid-area:intro]`}>
        <h1 className="text-[24px] font-bold leading-[1.3] tracking-[-0.035em] lg:text-[28px]">
          {members.length === 0 ? "친구들을 기다려요!" : `${weekdayText(walk.startsAt)}에 같이 걸어요!`}
        </h1>
        <p className="mt-1 text-[15px] text-foreground-muted">{dayText(walk.startsAt)} {timeText(walk.startsAt)} · {paceText(walk)}</p>
      </section>
      <ul aria-label="함께 걷는 강아지" className="pointer-events-none relative z-10 [grid-area:stage] lg:my-auto lg:h-[360px]">
        {SPOTS.slice(0, walk.capacity - 1).map((spot, index) => {
          const member = members.at(index);
          return (
            <li key={spot} className={`absolute flex flex-col items-center gap-1 ${spot}`}>
              <span aria-hidden className={`grid size-[52px] place-items-center overflow-hidden rounded-full border-2 border-white ${member ? "bg-brand-soft text-brand" : "border-dashed bg-foreground/40 text-white"}`}>
                {!member ? "+" : member.imageUrl ? <AssetImage src={member.imageUrl} alt="" className="size-full object-cover" /> : <PawIcon className="w-6" />}
              </span>
              <span className="rounded-2xl bg-white/90 px-3 py-1 text-center text-[13px]">
                {member ? <><strong className="block">{member.name}</strong>{member.isHost ? "모임장" : labelOf(GREETINGS, member.greeting)}</> : <strong>빈자리</strong>}
              </span>
            </li>
          );
        })}
      </ul>
      <section className={`${panel} flex flex-col gap-4 self-start p-6 [grid-area:side]`}>
        {isHost ? (
          <>
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.02em]">{left}자리 비어 있어요</h2>
              <p className="mt-1 text-[14px] leading-[1.5] text-foreground-muted">조건이 맞는 강아지가 신청하면 바로 확정되고 알림이 와요.</p>
            </div>
            <Facts rows={[["만남 위치", `서울숲 ${place}`], ["체중", labelOf(WEIGHT_LIMITS, walk.weightLimit)], ["입질·달려듦", walk.allowsReactive ? "받아요" : "받지 않아요"]]} />
            <NoticeForm notice={notice} isBusy={isBusy} onNotify={onNotify} />
          </>
        ) : (
          <>
            <ul className="flex flex-col gap-4">
              <Point title={`서울숲 ${place}`}>확정된 참가자에게만 보여요</Point>
              <Point title="모임장 공지">{notice ?? "아직 공지가 없어요."}</Point>
            </ul>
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

function NoticeForm({ notice, isBusy, onNotify }: { notice: string | null } & Pick<Props, "isBusy" | "onNotify">) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onNotify(text.trim(), () => setText(""));
      }}
      className="flex flex-col gap-2.5"
    >
      <label htmlFor="walk-notice" className="text-[15px] font-bold">참가자에게 공지하기</label>
      {notice && <p role="status" className="text-[14px] leading-[1.5] text-foreground-muted wrap-anywhere">보낸 공지: {notice}</p>}
      <textarea id="walk-notice" rows={2} maxLength={200} value={text} onChange={(event) => setText(event.target.value)}
        placeholder="늦거나 만날 위치가 바뀌면 알려 주세요" className="resize-none rounded-2xl border border-surface-border bg-white px-4 py-3 text-[16px]" />
      <button type="submit" disabled={isBusy || !text.trim()} className={mainButton}>공지 보내기</button>
    </form>
  );
}
