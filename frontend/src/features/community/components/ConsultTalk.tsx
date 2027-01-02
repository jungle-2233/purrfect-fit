import type { ReactNode, Ref } from "react";
import type { useConsult } from "../hooks/useConsult";
import type { Consult } from "../types";
import { HurryCard, SendCard } from "./ConsultAside";
import { ConsultProgress, ConsultWaiting } from "./ConsultProgress";
import { MyWords, PetNotes, ReplyCard } from "./ConsultReply";
import { cardStyle, softButton } from "./styles";
import { UrgentNotice } from "./UrgentNotice";

type Props = {
  consult: ReturnType<typeof useConsult>;
  /** 수의사에게 보낸 내 상담. 최신순 */
  sent: Consult[];
  /** 가장 새로운 소식의 제목. 상태가 바뀌면 초점을 여기로 옮긴다. */
  newsRef: Ref<HTMLHeadingElement>;
  onFindHospital: () => void;
};

/** 물은 뒤 입력칸 아래: 가운데에는 내가 쓴 말과 답, 오른쪽에는 급할 때 할 일과 수의사에게 보내기 */
export function ConsultTalk({ consult, sent, newsRef, onFindHospital }: Props) {
  const { lines, reply, askError, retry } = consult;
  const isUrgent = reply?.isUrgent;
  return (
    <TalkLayout side={!isUrgent && (
      // 위험할 때는 수의사의 답을 기다리지 않도록 병원 안내만 보여 준다
      <><HurryCard onFindHospital={onFindHospital} />{reply && <SendCard pet={reply.pet} consult={consult} />}</>
    )}>
      <MyWords lines={lines} titleRef={newsRef} />
      {askError ? (
        <section className={cardStyle}>
          <p role="alert" className="text-[15px]">{askError}</p>
          <button type="button" onClick={() => void retry()} className={`mt-3 w-full ${softButton}`}>다시 물어보기</button>
        </section>
      ) : !reply ? <p role="status" className={`text-[15px] text-foreground-muted ${cardStyle}`}>답을 찾고 있어요.</p> : (
        <>
          {isUrgent && <UrgentNotice onFindHospital={onFindHospital} />}
          <ReplyCard consult={reply}>{!isUrgent && <PetNotes reply={reply} sent={sent} />}</ReplyCard>
        </>
      )}
    </TalkLayout>
  );
}

type SentProps = { consult: Consult; newsRef: Ref<HTMLHeadingElement>; onAskEveryone: () => Promise<void>; onFindHospital: () => void };

/** 수의사에게 보낸 상담을 열었을 때 */
export function SentTalk({ consult, newsRef, onAskEveryone, onFindHospital }: SentProps) {
  return (
    <TalkLayout side={<><ConsultWaiting consult={consult} newsRef={newsRef} onAskEveryone={onAskEveryone} /><HurryCard onFindHospital={onFindHospital} /></>}>
      <MyWords lines={consult.question.split("\n")} />
      <ConsultProgress consult={consult} newsRef={newsRef} onFindHospital={onFindHospital} />
    </TalkLayout>
  );
}

/** 답이 짧아도 입력칸이 화면 위까지 올라오게 높이를 남긴다. */
function TalkLayout({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-[80dvh] grid-cols-[minmax(0,1fr)] content-start items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:-mx-24 xl:grid-cols-[minmax(0,1fr)_minmax(0,560px)_minmax(0,1fr)]">
      <section aria-label="상담 내용" className="flex min-w-0 flex-col gap-3.5 xl:col-start-2">{children}</section>
      <aside aria-label="다음에 할 일" className="flex min-w-0 flex-col gap-3.5 xl:max-w-[320px]">{side}</aside>
    </div>
  );
}
