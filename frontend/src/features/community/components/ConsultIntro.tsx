import Link from "next/link";
import type { DogProfile } from "@/entities/pet/types";
import { CONSULT_STEPS, consultTopics } from "../consultText";
import type { ConsultStatus, ConsultTopic } from "../types";
import { mainButton, softButton } from "./styles";

type Props = {
  dog: DogProfile | null;
  needsLogin: boolean;
  /** 로그인한 뒤 돌아올 주소 */
  path: string;
  topic: ConsultTopic | null;
  /** 수의사에게 보낸 상담이면 그 상태 */
  status?: ConsultStatus | null;
  isBusy: boolean;
  onPickTopic: (topic: ConsultTopic) => void;
  onRestart: () => void;
};

/** 상담 중 입력칸 아래: 고를 주제. 수의사가 맡은 뒤에는 주제 대신 진행 단계를 보여 준다. */
export function ConsultIntro({ dog, needsLogin, path, topic, status, isBusy, onPickTopic, onRestart }: Props) {
  if (needsLogin) return <Link href={`/login?next=${encodeURIComponent(path)}`} className={`self-center ${mainButton}`}>로그인하기</Link>;
  if (!dog && !status) return <Link href="/dog-profile" className={`self-center ${mainButton}`}>강아지 등록하기</Link>;
  return (
    <div className="-mt-2 flex flex-col items-center gap-3 text-center">
      {status && status !== "sent" ? (
        <ol aria-label="상담 진행" className="flex flex-wrap justify-center gap-2 text-[12px] font-bold">
          {CONSULT_STEPS.map((step, index) => (
            <li key={step.status} aria-current={step.status === status ? "step" : undefined}
              className="rounded-full bg-surface-muted px-2.5 py-1 text-brand aria-[current=step]:bg-brand aria-[current=step]:text-white">
              {index + 1}. {step.label}
            </li>
          ))}
        </ol>
      ) : dog && (
        <div role="group" aria-label="상담 주제" className="flex flex-wrap justify-center gap-2">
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
    </div>
  );
}
