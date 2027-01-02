import type { ReactNode, Ref } from "react";
import { isUrgent } from "../consultText";
import type { useConsult } from "../hooks/useConsult";
import type { Consult } from "../types";
import { HurryCard, SendCard } from "./ConsultAside";
import { ConsultProgress, ConsultWaiting } from "./ConsultProgress";
import { MyWords, PetNotes, ReplyCard } from "./ConsultReply";
import { cardStyle, replySide, softButton, TALK_WIDTH } from "./styles";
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
          {before ? <ReplyCard consult={before} /> : <p className={`w-fit text-[15px] text-foreground-muted ${cardStyle}`}>답을 받지 못했어요.</p>}
        </div>
      ))}
      <div id={LATEST_ID} className="flex scroll-mt-[170px] flex-col gap-3.5 [@media(min-width:64rem)_and_(min-height:800px)]:scroll-mt-[260px]">
        <MyWords lines={[turns[latest].text]} titleRef={newsRef} />
        {askError ? (
          <section className={`${cardStyle} ${replySide}`}>
            <p role="alert" className="text-[15px]">{askError}</p>
            <button type="button" onClick={() => void retry()} className={`mt-3 w-full ${softButton}`}>다시 물어보기</button>
          </section>
        ) : !reply ? <p role="status" className={`w-fit text-[15px] text-foreground-muted ${cardStyle}`}>답을 찾고 있어요.</p>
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

/** 입력칸과 같은 폭으로 가운데에 둔다. 오른쪽 안내가 없으면 대화가 그 폭을 다 쓴다. 답이 짧아도 입력칸이 화면 위까지 올라오게 높이를 남긴다. */
function TalkLayout({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className={`mx-auto grid min-h-[80dvh] w-full grid-cols-[minmax(0,1fr)] content-start items-start gap-5 lg:has-[>aside:not(:empty)]:grid-cols-[minmax(0,1fr)_300px] ${TALK_WIDTH}`}>
      <section aria-label="상담 내용" className="flex min-w-0 flex-col gap-3.5">{children}</section>
      <aside aria-label="다음에 할 일" className="top-[170px] flex min-w-0 flex-col gap-3.5 empty:hidden lg:sticky [@media(min-width:64rem)_and_(min-height:800px)]:top-[260px]">{side}</aside>
    </div>
  );
}
