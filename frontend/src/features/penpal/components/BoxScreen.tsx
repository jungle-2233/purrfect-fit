import Link from "next/link";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import { useConfirm } from "@/components/useConfirm";
import type { DogProfile } from "@/entities/pet/types";
import { isUnread, SLOT_MAX, takesSlot } from "../text";
import type { PenpalState } from "../types";
import { PenpalLayout } from "./PenpalLayout";
import { ThreadList } from "./ThreadList";

interface BoxScreenProps {
  dog: DogProfile;
  penpal: PenpalState;
  /** 방금 끝낸 펜팔이 있으면 보여 줄 안내 */
  notice: string | null;
  isBusy: boolean;
  error: string | null;
  onRejoin: () => void;
  onLeave: () => void;
}

const BUTTON = "flex min-h-12 items-center justify-center rounded-full bg-brand px-6 text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60";

/** 편지함: 무대에는 내 강아지만 있고, 편지를 고르면 대화창으로 간다. */
export function BoxScreen({ dog, penpal: { isOn, threads, nextFirstLetterAt }, notice, isBusy, error, onRejoin, onLeave }: BoxScreenProps) {
  const { confirm, dialog } = useConfirm();
  const penpals = threads.filter(takesSlot);
  const received = threads.filter(({ status, isFirstMine }) => status === "waiting" && !isFirstMine);
  const ended = threads.filter(({ status }) => status === "ended");
  const isFull = penpals.length >= SLOT_MAX;
  const isSentToday = nextFirstLetterAt !== null;

  async function leave() {
    if (await confirm("개개팅 참여를 끌까요?", "참여 끄기", { detail: "새 친구는 더 만나지 않고, 하던 펜팔은 그대로 이어져요." })) onLeave();
  }

  return (
    <PenpalLayout
      title={threads.some(isUnread) ? `${dog.name}에게 편지가 왔어요.` : `${dog.name}의 편지함이에요.`}
      intro={
        <>
          {notice && <p role="status" className="self-start rounded-full bg-safe-soft px-4 py-2 text-[14px] leading-[1.4] font-bold text-safe wrap-anywhere"><span aria-hidden>✓ </span>{notice}</p>}
          <p className="text-[16px] leading-[1.5] text-foreground-muted max-lg:hidden">
            편지를 열면 친구가 {dog.name} 옆으로 와요.
          </p>
        </>
      }
      stage={<MyDogStage dog={dog} />}
      side={
        <>
          <h2 className="text-[22px] font-bold leading-[1.3] tracking-[-0.03em] max-lg:sr-only">편지함</h2>
          {penpals.length > 0 && <ThreadList title="펜팔" threads={penpals} hasLimit />}
          {received.length > 0 && <ThreadList title="받은 첫 편지" threads={received} hasLimit />}
          {ended.length > 0 && <ThreadList title="끝난 펜팔" threads={ended} />}
        </>
      }
      isActionLeft
      action={
        <div className="flex flex-col gap-3 lg:items-start">
          {!isOn && <p className="text-[14px] leading-[1.5] text-foreground-muted">참여를 꺼 두었어요. 하던 펜팔은 이어서 할 수 있어요.</p>}
          {isOn && isFull && <p className="text-[14px] leading-[1.5] text-foreground-muted">펜팔 {SLOT_MAX}자리가 모두 찼어요. 자리가 비면 새 강아지를 만날 수 있어요.</p>}
          {isOn && !isFull && isSentToday && <p className="text-[14px] leading-[1.5] text-foreground-muted">새 첫 편지는 하루에 한 통 보낼 수 있어요. 내일 새 강아지를 만나 보세요.</p>}
          <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
          {isOn && !isFull && !isSentToday && <Link href="/penpal?view=new" className={BUTTON}>새 강아지 만나기</Link>}
          {isOn ? (
            <button type="button" disabled={isBusy} onClick={() => void leave()} className="min-h-11 text-[13px] text-foreground-muted underline underline-offset-2 hover:text-foreground disabled:opacity-60">
              개개팅 참여 끄기
            </button>
          ) : (
            <button type="button" disabled={isBusy} onClick={onRejoin} className={BUTTON}>다시 참여하기</button>
          )}
          {dialog}
        </div>
      }
    />
  );
}
