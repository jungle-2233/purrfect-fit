import { LETTER_MAX, limitText, QUESTIONS } from "../text";
import type { PenpalDog } from "../types";
import { PenpalLayout } from "./PenpalLayout";
import { PhotoStage } from "./PhotoStage";
import { QuestionPills } from "./QuestionPills";
import { StagePill } from "./StagePill";

interface WriteScreenProps {
  dog: PenpalDog;
  question: string;
  body: string;
  replyLimitMinutes: number;
  isBusy: boolean;
  error: string | null;
  onQuestion: (question: string) => void;
  onChange: (body: string) => void;
  onBack: () => void;
  onSend: () => void;
}

/** 질문 카드를 보며 첫 편지를 쓴다. */
export function WriteScreen({ dog, question, body, replyLimitMinutes, isBusy, error, onQuestion, onChange, onBack, onSend }: WriteScreenProps) {
  return (
    <PenpalLayout
      title={question}
      intro={
        <>
          <p className="text-[16px] leading-[1.5] text-foreground-muted">다른 질문으로 바꿔도 돼요.</p>
          <QuestionPills questions={QUESTIONS.filter((other) => other !== question)} onPick={onQuestion} />
        </>
      }
      stage={
        <>
          <StagePill disabled={isBusy} onPress={onBack}>돌아가기</StagePill>
          <PhotoStage dog={dog} className="h-[150px] lg:h-[380px]" />
        </>
      }
      action={
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
          className="mx-auto flex w-full max-w-[760px] flex-col gap-2 rounded-[28px] bg-surface py-2.5 pl-[22px] pr-2.5 pt-[18px] shadow-[0_18px_40px_rgba(42,33,30,0.12)] focus-within:ring-2 focus-within:ring-brand"
        >
          <label htmlFor="first-letter" className="text-[14px] font-bold text-brand">{dog.name} 보호자에게</label>
          <textarea
            id="first-letter"
            autoFocus
            value={body}
            maxLength={LETTER_MAX}
            readOnly={isBusy}
            onChange={(event) => onChange(event.target.value)}
            placeholder="편하게 인사를 건네 보세요"
            className="h-[108px] w-full resize-none bg-transparent pr-3 text-[16px] leading-[1.7] outline-none placeholder:text-foreground-muted lg:h-[84px]"
          />
          <p role="alert" className="text-[13px] font-bold text-danger empty:hidden">{error}</p>
          <div className="flex items-center justify-between gap-3 text-[13px] text-foreground-muted">
            <span>{limitText(replyLimitMinutes)} 안에 답장이 오면 펜팔이 돼요.</span>
            <span className="flex shrink-0 items-center gap-3">
              {body.length}/{LETTER_MAX}
              <button
                type="submit"
                aria-label="편지 보내기"
                disabled={isBusy || !body.trim()}
                className="grid size-11 place-items-center rounded-full bg-brand transition hover:bg-brand-hover disabled:opacity-60"
              >
                <img src="/figma-1223/icon-arrow-up.svg" alt="" width={18} height={18} />
              </button>
            </span>
          </div>
        </form>
      }
    />
  );
}
