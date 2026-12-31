import type { ReactNode } from "react";
import { MyDogStage } from "@/components/dog-3d/MyDogStage";
import type { DogProfile } from "@/entities/pet/types";
import { useLetters } from "../hooks/useLetters";
import { dayText, SLOT_MAX, SUSPENDED_TEXT, timeText } from "../text";
import type { LetterDraft, PenpalState, PenpalThread } from "../types";
import { BackToList } from "./BackToList";
import { LetterList } from "./LetterList";
import { PenpalFrame } from "./PenpalFrame";
import { OpponentStage } from "./OpponentStage";
import { ReplyForm } from "./ReplyForm";
import { ThreadMenu } from "./ThreadMenu";

interface LettersScreenProps {
  dog: DogProfile;
  thread: PenpalThread;
  /** 펜팔 자리가 비어 있는지. 받은 첫 편지에 답장하려면 있어야 한다. */
  hasSlot: boolean;
  /** 이용이 정지됐는지. 받은 첫 편지에 답장할 수 없다. */
  isSuspended: boolean;
  draft: LetterDraft;
  onWrite: (body: string) => void;
  onSent: () => void;
  /** 편지를 읽거나 보내 편지함이 달라졌을 때 */
  onChanged: () => void;
  /** 내가 펜팔을 끝내 편지함에서 사라졌을 때 */
  onEnded: (next: PenpalState, notice: string | null) => void;
}

/** 대화창: 왼쪽에 주고받은 편지, 오른쪽 무대에 내 강아지와 상대 강아지가 함께 있다. 끝난 펜팔이면 내 강아지만 남고 답장할 수 없다. */
export function LettersScreen({ dog, thread, hasSlot, isSuspended, draft, onWrite, onSent, onChanged, onEnded }: LettersScreenProps) {
  const { letters, isSending, error, send } = useLetters(thread.penpalId, thread.lastLetter.letterId, onChanged);
  const { status, isFirstMine, replyDueAt, viewableUntil } = thread;
  const { name } = thread.dog;
  const due = timeText(replyDueAt, new Date());

  const isWaiting = status === "waiting";
  const isEnded = status === "ended";
  const canReply = status === "active" || (isWaiting && !isFirstMine && hasSlot && !isSuspended);
  let note: string | null = null;
  if (isWaiting && isFirstMine) note = `${name} 보호자가 ${due}까지 답장하면 펜팔이 되고, 편지를 이어서 쓸 수 있어요.`;
  else if (isWaiting && isSuspended) note = SUSPENDED_TEXT;
  else if (isWaiting && hasSlot) note = `${due}까지 답장하면 ${name} 보호자와 펜팔이 돼요.`;
  else if (isWaiting) note = `펜팔 ${SLOT_MAX}자리가 모두 찼어요. ${due} 전에 자리가 비면 답장할 수 있어요.`;

  return (
    <PenpalFrame>
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-[minmax(0,1fr)] content-start gap-x-10 gap-y-5 px-4 pt-4 pb-6 sm:px-6 lg:h-[calc(100svh-120px)] lg:min-h-[480px] lg:flex-none lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:grid-rows-[minmax(0,1fr)] xl:px-[120px]">
        <section className="flex min-w-0 flex-col gap-4 lg:min-h-0">
          <div className="flex items-center gap-3">
            <BackToList />
            <h1 className="min-w-0 text-[20px] font-bold leading-[1.3] tracking-[-0.03em] wrap-anywhere">{name} 보호자</h1>
            <ThreadMenu thread={thread} onEnded={onEnded} />
          </div>
          {letters ? <LetterList letters={letters} name={name} /> : !error && <p role="status" className="text-[14px] text-foreground-muted lg:flex-1">편지를 가져오는 중이에요.</p>}
          {note && <p className={`text-[13px] leading-[1.6] text-foreground-muted ${canReply ? "" : "rounded-[26px] bg-white/45 px-5 py-3.5"}`}>{note}</p>}
          {isEnded && (
            <div className="rounded-[26px] bg-white/55 px-5 py-4">
              {/* 볼 수 있는 마지막 시각이 없으면 답장 기한이 지나 목록에서 사라진 첫 편지다 */}
              <p className="text-[16px] font-bold">{viewableUntil ? "펜팔이 끝났어요." : "답장할 수 있는 시간이 지났어요."}</p>
              {viewableUntil && <p className="mt-1 text-[14px] leading-[1.6] text-foreground-muted">주고받은 편지는 {dayText(viewableUntil, new Date())}까지 볼 수 있어요.</p>}
            </div>
          )}
          <p role="alert" className="text-[13px] font-bold leading-[1.5] text-danger empty:hidden">{isEnded && letters ? null : error}</p>
          {letters && canReply && (
            <ReplyForm body={draft.body} isSending={isSending} onChange={onWrite}
              onSend={async () => {
                if (await send(draft)) onSent();
              }} />
          )}
        </section>
        <div className="flex min-w-0 items-center justify-center">
          {/* 3D 강아지는 왼쪽을 보고 서 있어, 상대를 왼쪽에 두고 좌우를 뒤집어야 마주 본다 */}
          {!isEnded && <StageSide name={name}><OpponentStage dog={thread.dog} className="h-[170px] lg:h-[340px]" /></StageSide>}
          {isEnded ? <MyDogStage dog={dog} /> : <StageSide name={dog.name}><MyDogStage dog={dog} className="h-[170px] lg:h-[340px]" /></StageSide>}
        </div>
      </div>
    </PenpalFrame>
  );
}

/** 이름표를 단 강아지 한 마리의 자리 */
function StageSide({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center">
      <span className="max-w-full truncate rounded-full bg-surface px-3.5 py-1.5 text-[13px] font-bold text-brand">{name}</span>
      {children}
    </div>
  );
}
