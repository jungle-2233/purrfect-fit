import Link from "next/link";
import type { ReactNode, Ref } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { CONSULT_STEPS, consultTopics } from "../consultText";
import type { ConsultStatus, ConsultTopic } from "../types";
import { homeTitle, mainButton, softButton } from "./styles";

type Props = {
  dog: DogProfile | null;
  /** 상담에 참고하는 강아지 정보 */
  facts: string | null;
  needsLogin: boolean;
  /** 로그인한 뒤 돌아올 주소 */
  path: string;
  /** 물은 말. 아직 묻지 않았으면 비어 있다. */
  question?: string;
  topic: ConsultTopic | null;
  /** 수의사에게 보낸 상담이면 그 상태 */
  status?: ConsultStatus | null;
  isBusy: boolean;
  titleRef?: Ref<HTMLHeadingElement>;
  onPickTopic: (topic: ConsultTopic) => void;
  onRestart: () => void;
  onBack: () => void;
};

/** 상담 중일 때 왼쪽: 물은 말과 고를 주제. 수의사가 맡은 뒤에는 주제 대신 진행 단계를 보여 준다. */
export function ConsultIntro({ dog, facts, needsLogin, path, question, topic, status, isBusy, titleRef, onPickTopic, onRestart, onBack }: Props) {
  const picked = consultTopics.find((item) => item.topic === topic);
  const title = (children: ReactNode) => <h1 ref={titleRef} tabIndex={-1} className={`${homeTitle} line-clamp-4 wrap-anywhere`}>{children}</h1>;

  return (
    <>
      <button type="button" onClick={onBack} className="-mt-3 flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-brand hover:underline">
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        친구들 소식으로
      </button>
      {needsLogin ? (
        <>{title("로그인하면 AI 건강 상담을 할 수 있어요")}<Link href={`/login?next=${encodeURIComponent(path)}`} className={mainButton}>로그인하기</Link></>
      ) : !dog && !status ? (
        <>{title("강아지를 등록하면 AI 건강 상담을 할 수 있어요")}<Link href="/dog-profile" className={mainButton}>강아지 등록하기</Link></>
      ) : (
        <>
          {title(question ?? (picked ? <>{picked.label}, 무엇이<br />궁금하세요?</> : <>{dog?.name}, 어디가<br />걱정되세요?</>))}
          {facts && <p className="text-[15px] break-keep text-foreground-muted">{facts}</p>}
          {status && status !== "sent" ? (
            <ol aria-label="상담 진행" className="flex flex-wrap gap-2 text-[12px] font-bold">
              {CONSULT_STEPS.map((step, index) => (
                <li key={step.status} aria-current={step.status === status ? "step" : undefined}
                  className="rounded-full bg-surface-muted px-2.5 py-1 text-brand aria-[current=step]:bg-brand aria-[current=step]:text-white">
                  {index + 1}. {step.label}
                </li>
              ))}
            </ol>
          ) : dog && (
            <div role="group" aria-label="상담 주제" className="flex flex-wrap gap-2">
              {consultTopics.map(({ topic: name, label }) => (
                <button key={name} type="button" aria-pressed={topic === name} disabled={isBusy} className={softButton}
                  onClick={() => onPickTopic(name)}>{label}</button>
              ))}
            </div>
          )}
          {dog && !status && <p className="text-[13px] break-keep text-foreground-muted">적은 말은 외부 AI가 읽고 급한지와 주제를 골라요. 답은 사람이 확인한 자료로 보여 줘요.</p>}
          {status === "done" && (
            <>
              <p className="text-[14px] break-keep text-foreground-muted">이 상담은 끝났어요. 더 궁금하면 새 상담을 시작해 주세요.</p>
              <button type="button" onClick={onRestart} className={mainButton}>새 상담 시작</button>
            </>
          )}
        </>
      )}
    </>
  );
}
