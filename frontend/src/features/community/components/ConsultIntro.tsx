import Link from "next/link";
import type { ReactNode, Ref } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { withParticle } from "@/lib/particle";
import { exampleTopics } from "../consultExamples";
import { dogFacts } from "../consultText";
import type { useConsult } from "../hooks/useConsult";
import { CONSULT_PATH } from "../text";
import { homeTitle, mainButton, softButton } from "./styles";

type Props = { dog: DogProfile | null; needsLogin: boolean; consult: ReturnType<typeof useConsult>; titleRef?: Ref<HTMLHeadingElement>; onBack: () => void };

/** 상담 중일 때 왼쪽: 물은 말과 고를 주제 */
export function ConsultIntro({ dog, needsLogin, consult, titleRef, onBack }: Props) {
  const { topic, lines, isAsking, isSending, pickTopic } = consult;
  const title = (children: ReactNode) => <h1 ref={titleRef} tabIndex={-1} className={`${homeTitle} line-clamp-4 wrap-anywhere`}>{children}</h1>;

  return (
    <>
      <button type="button" onClick={onBack} className="-mt-3 flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-brand hover:underline">
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        친구들 소식으로
      </button>
      {needsLogin ? (
        <>{title("로그인하면 AI 건강 상담을 할 수 있어요")}<Link href={`/login?next=${encodeURIComponent(CONSULT_PATH)}`} className={mainButton}>로그인하기</Link></>
      ) : !dog ? (
        <>{title("강아지를 등록하면 AI 건강 상담을 할 수 있어요")}<Link href="/dog-profile" className={mainButton}>강아지 등록하기</Link></>
      ) : (
        <>
          {title(lines.at(-1) ?? <>{dog.name}, 어디가<br />걱정되세요?</>)}
          <p className="text-[15px] break-keep text-foreground-muted">{dogFacts(dog)}</p>
          <div role="group" aria-label="상담 주제" className="flex flex-wrap gap-2">
            {exampleTopics.map(({ topic: name }) => (
              <button key={name} type="button" aria-pressed={topic === name} disabled={isAsking || isSending} className={softButton}
                onClick={() => void pickTopic(name, `${withParticle(name, "이", "가")} 걱정돼요`)}>{name}</button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
