import { withParticle } from "@/lib/particle";
import { dogFacts, QUESTIONS, reasonText } from "../text";
import type { PenpalState } from "../types";
import { BackToList } from "./BackToList";
import { LeaveButton } from "./LeaveButton";
import { PenpalLayout } from "./PenpalLayout";
import { PhotoStage } from "./PhotoStage";
import { QuestionPills } from "./QuestionPills";
import { StagePill } from "./StagePill";

interface DrawScreenProps {
  myName: string;
  drawn: NonNullable<PenpalState["drawn"]>;
  redrawsLeft: number;
  isBusy: boolean;
  error: string | null;
  /** 편지함에 편지가 있어 돌아갈 수 있는지 */
  hasThreads: boolean;
  onRedraw: () => void;
  onLeave: () => void;
  /** 고른 질문으로 편지 쓰기를 연다. */
  onWrite: (question: string) => void;
}

/** 새로 뽑힌 상대를 보여 주고, 다시 뽑거나 첫 편지를 쓰게 한다. */
export function DrawScreen({ myName, drawn: { dog, reason }, redrawsLeft, isBusy, error, hasThreads, onRedraw, onLeave, onWrite }: DrawScreenProps) {
  return (
    <PenpalLayout
      title={`${withParticle(dog.name, "을", "를")} 만났어요. 인사해 볼까요?`}
      intro={
        <>
          {hasThreads && <div className="-order-1"><BackToList /></div>}
          <p className="text-[16px] leading-[1.5] text-foreground-muted">
            {dogFacts(dog)}
            <br />
            {reasonText(reason, myName)}
          </p>
          <QuestionPills questions={QUESTIONS} onPick={onWrite} />
        </>
      }
      stage={
        <>
          <StagePill disabled={isBusy || redrawsLeft === 0} onPress={onRedraw}>
            {redrawsLeft > 0 ? `다시 뽑기 · ${redrawsLeft}번 남음` : "다시 뽑기를 모두 썼어요"}
          </StagePill>
          <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
          <PhotoStage dog={dog} />
        </>
      }
      action={
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onWrite(QUESTIONS[0])}
            className="flex min-h-[52px] w-full max-w-[760px] items-center justify-between gap-2 rounded-full bg-surface pl-5 pr-1 text-left text-[16px] text-foreground-muted shadow-[0_18px_40px_rgba(42,33,30,0.12)] transition hover:bg-white disabled:opacity-60"
          >
            <span className="min-w-0 truncate">{dog.name} 보호자에게 첫 편지 쓰기</span>
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand">
              <img src="/figma-1223/icon-arrow-up.svg" alt="" width={18} height={18} />
            </span>
          </button>
          {/* 편지가 있으면 편지함에서 끈다 */}
          {!hasThreads && <LeaveButton isBusy={isBusy} onLeave={onLeave} />}
        </div>
      }
    />
  );
}
