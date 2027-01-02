import type { ReactNode, Ref } from "react";
import { isUrgent } from "../consultText";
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
  hospitals: ReactNode;
};

/** 가장 새로 물은 말. 더 물으면 그쪽으로 내려간다. */
export const LATEST_ID = "consult-latest";

/** 물은 뒤 입력칸 아래: 가운데에는 물은 말과 그 답이 차례로, 오른쪽에는 급할 때 할 일과 수의사에게 보내기 */
export function ConsultTalk({ consult, sent, newsRef, hospitals }: Props) {
  const { turns, reply, askError, retry } = consult;
  const latest = turns.length - 1;
  const isUrgent = reply?.isUrgent;
  return (
    <TalkLayout side={!isUrgent && (
      // 위험할 때는 수의사의 답을 기다리지 않도록 병원 안내만 보여 준다
      <><HurryCard key={latest} hospitals={hospitals} />{reply && <SendCard pet={reply.pet} consult={consult} />}</>
    )}>
      {turns.slice(0, -1).map(({ text, reply: before }, index) => (
        <div key={index} className="flex flex-col gap-3.5">
          <MyWords lines={[text]} />
          {before ? <ReplyCard consult={before} /> : <p className={`text-[15px] text-foreground-muted ${cardStyle}`}>답을 받지 못했어요.</p>}
        </div>
      ))}
      <div id={LATEST_ID} className="flex scroll-mt-[170px] flex-col gap-3.5">
        <MyWords lines={[turns[latest].text]} titleRef={newsRef} />
        {askError ? (
          <section className={cardStyle}>
            <p role="alert" className="text-[15px]">{askError}</p>
            <button type="button" onClick={() => void retry()} className={`mt-3 w-full ${softButton}`}>다시 물어보기</button>
          </section>
        ) : !reply ? <p role="status" className={`text-[15px] text-foreground-muted ${cardStyle}`}>답을 찾고 있어요.</p>
          : isUrgent ? <UrgentNotice key={latest} hospitals={hospitals} reason={reply.aiAnswer} />
          : <ReplyCard consult={reply}><PetNotes reply={reply} sent={sent} /></ReplyCard>}
      </div>
    </TalkLayout>
  );
}

type SentProps = { consult: Consult; newsRef: Ref<HTMLHeadingElement>; onAskEveryone: () => Promise<void>; hospitals: ReactNode };

/** 수의사에게 보낸 상담을 열었을 때. 추가 질문이 위험하면 병원 안내가 두 번 나오지 않게 오른쪽 안내를 뺀다. */
export function SentTalk({ consult, newsRef, onAskEveryone, hospitals }: SentProps) {
  return (
    <TalkLayout side={<><ConsultWaiting consult={consult} newsRef={newsRef} onAskEveryone={onAskEveryone} />{!isUrgent(consult.followUp ?? "") && <HurryCard key={consult.consultId} hospitals={hospitals} />}</>}>
      <MyWords lines={consult.question.split("\n")} />
      <ConsultProgress consult={consult} newsRef={newsRef} hospitals={hospitals} />
    </TalkLayout>
  );
}

/** 답이 짧아도 입력칸이 화면 위까지 올라오게 높이를 남긴다. */
function TalkLayout({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-[80dvh] grid-cols-[minmax(0,1fr)] content-start items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:-mx-24 xl:grid-cols-[minmax(0,1fr)_minmax(0,560px)_minmax(0,1fr)]">
      <section aria-label="상담 내용" className="flex min-w-0 flex-col gap-3.5 xl:col-start-2">{children}</section>
      <aside aria-label="다음에 할 일" className="top-[170px] flex lg:sticky min-w-0 flex-col gap-3.5 xl:max-w-[320px]">{side}</aside>
    </div>
  );
}
