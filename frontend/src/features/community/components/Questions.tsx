"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { addQuestion, fetchQuestions } from "../api";
import { useList } from "../hooks/useList";
import { agoText, petFacts, QUESTION_TOPICS } from "../text";
import type { Question, QuestionBoard } from "../types";
import { Board } from "./Board";
import { CareRecords } from "./CareRecords";
import { Empty, MyPetCard, MyRow } from "./MyPetCard";
import { PostForm } from "./PostForm";
import { PostItem } from "./PostItem";
import { cardStyle, softButton } from "./styles";

const TEXT = {
  qna: { title: "질문(Q&A)", intro: "비슷한 아이를 키우는 보호자끼리 묻고 답해요.", placeholder: "사이즈, 입히는 법, 세탁을 찾아보세요" },
  care: { title: "건강·케어", intro: "먼저 겪어 본 보호자가 답해 드려요.", placeholder: "발 닦기, 양치, 털 관리를 찾아보세요" },
};

function badgeOf({ topAnswer, answerCount }: Question) {
  if (topAnswer?.isAccepted) return { label: "답변 채택", tone: "done" } as const;
  return { label: answerCount > 0 ? "답변이 있어요" : "답변을 기다려요", tone: "wait" } as const;
}

/** 보호자끼리 묻고 답하는 화면. 옷·용품은 qna, 몸 관리는 care로 나눈다. */
export function Questions({ board }: { board: QuestionBoard }) {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const { items, isFailed, setItems } = useList(useCallback(() => fetchQuestions(board), [board]));
  const topics = QUESTION_TOPICS[board];
  const mine = items?.filter(({ isMine }) => isMine) ?? [];
  const now = new Date();

  return (
    <Board
      {...TEXT[board]} askLabel="질문하기" topics={topics} posts={items} isFailed={isFailed}
      renderForm={(firstTitle, close) => (
        <PostForm label="질문 쓰기" topics={topics} firstTitle={firstTitle} profile={profile} onClose={close}
          onSave={async (draft, writer) => setItems(await addQuestion(board, draft, writer))} />
      )}
      renderPost={(question) => {
        const { questionId, title, body, topAnswer, petName, answerCount, createdAt } = question;
        const meta = [`${petName} 보호자`, petFacts(question), answerCount > 0 && `답변 ${answerCount}`, agoText(createdAt, now)].filter(Boolean).join(" · ");
        return <PostItem key={questionId} title={title} body={body} answer={topAnswer?.body} badge={badgeOf(question)} meta={meta} />;
      }}
      aside={
        <>
          {dog && board === "care" && <CareRecords dog={dog} />}
          {dog && board === "qna" && (
            <MyPetCard dog={dog} title="내 질문">
              {mine.length > 0
                ? <ul>{mine.map(({ questionId, title, answerCount }) => <MyRow key={questionId} label={title} value={`답변 ${answerCount}`} />)}</ul>
                : <Empty>아직 올린 질문이 없어요.</Empty>}
            </MyPetCard>
          )}
          {board === "care" && (
            <section aria-label="상담 안내" className={cardStyle}>
              <h2 className="text-[17px] font-bold">아픈 것 같다면</h2>
              <p className="mt-1 mb-3 text-[15px] text-foreground-muted">보호자 답변 대신 수의사에게 물어보세요.</p>
              <Link href="/community/consults" className={`w-full ${softButton}`}>상담으로 가기</Link>
            </section>
          )}
        </>
      }
    />
  );
}
