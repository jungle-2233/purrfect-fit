"use client";

import Link from "next/link";
import { useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { addConsult, fetchConsults } from "../api";
import { useList } from "../hooks/useList";
import { agoText, CONSULT_TOPICS, consultStatus, petFacts } from "../text";
import { Board } from "./Board";
import { EmergencyNotice } from "./ConsultNotices";
import { Empty, MyPetCard, MyRow } from "./MyPetCard";
import { PostForm } from "./PostForm";
import { PostItem } from "./PostItem";
import { cardStyle } from "./styles";

const consultHref = (consultId: string) => `/community/consults/${consultId}`;

/** AI와 수의사에게 묻는 화면. 내 상담과 다른 보호자가 공개한 상담이 보인다. */
export function Consults() {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const { items, isFailed, setItems } = useList(fetchConsults);
  const [isPublic, setIsPublic] = useState(false);
  const mine = items?.filter(({ isMine }) => isMine) ?? [];
  const now = new Date();

  return (
    <Board
      title="상담" intro="AI가 먼저 답하고, 더 필요하면 수의사가 직접 답해 드려요." placeholder="증상이나 궁금한 점을 찾아보세요"
      askLabel="상담하기" topics={CONSULT_TOPICS} posts={items} isFailed={isFailed}
      renderForm={(firstTitle, close) => (
        <PostForm label="상담 쓰기" topics={CONSULT_TOPICS} firstTitle={firstTitle} profile={profile}
          onClose={() => { setIsPublic(false); close(); }}
          onSave={async (draft, writer) => setItems(await addConsult(draft, isPublic, writer))}>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface p-3.5 text-[15px]">
            <input type="checkbox" checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} className="mt-1 size-5 shrink-0 accent-brand" />
            <span><span className="font-bold">다른 보호자에게도 공개하기</span><span className="block text-[14px] text-foreground-muted">이름 없이 견종과 몸무게, 쓴 글과 답변이 보여요. 고르지 않으면 나만 볼 수 있어요.</span></span>
          </label>
        </PostForm>
      )}
      renderPost={(consult) => {
        const { consultId, title, body, aiAnswer, vetAnswer, isMine, isPublic: isOpen, createdAt } = consult;
        const meta = [petFacts(consult), isMine && (isOpen ? "내 상담" : "내 상담 · 나만 보여요"), agoText(createdAt, now)].filter(Boolean).join(" · ");
        return <PostItem key={consultId} href={consultHref(consultId)} title={title} body={body} answer={(vetAnswer ?? aiAnswer)?.body} badge={consultStatus(consult)} meta={meta} />;
      }}
      aside={
        <>
          {dog && (
            <MyPetCard dog={dog} title="내 상담">
              {mine.length > 0
                ? <ul>{mine.map((consult) => (
                    <MyRow key={consult.consultId} value={consultStatus(consult).label}
                      label={<Link href={consultHref(consult.consultId)} className="hover:underline">{consult.title}</Link>} />
                  ))}</ul>
                : <Empty>아직 올린 상담이 없어요.</Empty>}
            </MyPetCard>
          )}
          <EmergencyNotice />
          <section aria-label="답변하는 사람" className={cardStyle}>
            <h2 className="text-[17px] font-bold">누가 답하나요?</h2>
            <p className="mt-1 text-[15px] leading-[1.6] text-foreground-muted">AI가 먼저 답하고, 수의사 답변은 팀이 면허를 확인한 수의사만 써요. 진단이나 처방이 아닌 상담이에요.</p>
          </section>
        </>
      }
    />
  );
}
