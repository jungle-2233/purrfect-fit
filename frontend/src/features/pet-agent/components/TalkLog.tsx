import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { won } from "@/entities/cart/cart";
import type { useShoppingTurn } from "../hooks/useShoppingTurn";
import { ProfileChangeCard } from "../profile-change/ProfileChangeCard";
import type { Turn } from "../talkStore";
import { PickingCard } from "./PickingCard";
import { ReplyText } from "./ReplyText";

type Chat = ReturnType<typeof useShoppingTurn>;

const MINE = "ml-auto w-fit max-w-[88%] wrap-anywhere rounded-[22px] rounded-br-[6px] bg-brand-soft px-[18px] py-3 text-[15px] font-medium leading-[1.5] text-brand";

function replyOf(turn: Exclude<Turn, { status: "sending" }>): string {
  switch (turn.status) {
    case "answered": return turn.answer.reply;
    case "restored": return turn.reply;
    case "failed": return turn.message;
    case "needs_profile": return "우리 아이에게 맞는 상품을 찾으려면 먼저 아이 정보가 필요해요.";
  }
}

interface TalkLogProps {
  chat: Chat;
  turn: Turn;
  /** 답을 기다리는 동안 보여 줄 아이 치수 */
  facts: string[];
  needsLogin: boolean;
  approvalNotice?: string;
  onReply: (message: string) => void;
  onRetry: () => void;
  onStartOver: () => void;
}

/** 대화 화면 왼쪽: 주고받은 말과 지금 적용 중인 조건 */
export function TalkLog({ chat, turn, facts, needsLogin, approvalNotice, onReply, onRetry, onStartOver }: TalkLogProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const reply = useRef<HTMLDivElement>(null);
  const replies = turn.status === "answered" && turn.answer.status === "clarification"
    ? turn.answer.quickReplies ?? [] : [];
  const currentApprovalNotice = turn.status === "restored" || (turn.status === "answered" && turn.answer.replacement?.approved)
    ? approvalNotice : undefined;
  const showCurrentStock = chat.panel?.replacementUnavailable && (
    turn.status === "restored" || (turn.status === "answered" && turn.answer.replacement && !turn.answer.replacement.approved)
  );
  const currentCards = showCurrentStock
    ? chat.panel?.table?.find(row => row.key === "stock")?.cards.filter(card => card.bucket === "recommended")
    : undefined;

  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [turn]);

  /** 카드는 답변보다 늦게 뜬다. 답변부터 보이게 맞춰 카드가 아래에 숨지 않게 한다. */
  function showReply() {
    if (!viewport.current || !reply.current) return;
    // 양쪽 페이드 안에 답변과 첫 변화 항목을 맞추고, 공간이 부족하면 변화 항목을 우선한다.
    const top = viewport.current.getBoundingClientRect().top;
    const style = getComputedStyle(viewport.current);
    const replyTop = reply.current.getBoundingClientRect().top - (parseFloat(style.scrollPaddingTop) || 0);
    const change = viewport.current.querySelector('[aria-label="바뀐 내용"] li');
    const reveal = change
      ? change.getBoundingClientRect().bottom - viewport.current.clientHeight + (parseFloat(style.scrollPaddingBottom) || 0)
      : replyTop;
    viewport.current.scrollTop += Math.max(replyTop, reveal) - top;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <button
        type="button"
        onClick={onStartOver}
        className="min-h-11 w-fit shrink-0 rounded-full bg-white/60 px-4 text-[14px] font-bold text-brand transition hover:bg-white/90"
      >
        ← 새 대화
      </button>
      {/* relative가 없으면 sr-only 글자(absolute)가 이 칸을 벗어나 페이지 아래에 빈 공간이 생긴다. */}
      <div
        ref={viewport}
        role="region"
        aria-label="현재 대화"
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain max-lg:max-h-[50vh] scroll-fade"
      >
        <div className="flex min-h-full flex-col justify-end gap-4 pb-2 pr-1">
          {chat.previousMessages.map((message, index) => message.role === "user" ? (
            <p key={index} className={MINE}><span className="sr-only">보호자: </span>{message.text}</p>
          ) : <ReplyText key={index} text={message.text} isPast />)}
          {turn.text && <p className={MINE}><span className="sr-only">보호자: </span>{turn.text}</p>}
          {turn.status === "sending" ? <PickingCard facts={facts} progress={turn.progress} /> : (
            <ReplyText ref={reply} text={currentApprovalNotice ?? replyOf(turn)} isPast={Boolean(showCurrentStock)} />
          )}
          {showCurrentStock && <p role="status" className="text-[14px] text-warn">
            {currentCards?.length
              ? `현재 후보: ${currentCards.map(card => `${card.name} 개당 ${won(card.price)}`).join(", ")}. 이전 제안은 승인할 수 없어요.`
              : "현재 승인할 수 있는 교체안이 없어요."}
          </p>}
          {chat.petId && chat.sessionId && (
            <ProfileChangeCard petId={chat.petId} sessionId={chat.sessionId} refreshKey={turn}
              onLoaded={showReply} onApplied={chat.refreshPanel} />
          )}
          {replies.length > 0 && (
            <div role="group" aria-label="빠른 답변" className="flex flex-wrap gap-2">
              {replies.map((reply) => (
                <button key={reply} type="button" onClick={() => onReply(reply)}
                  className="min-h-11 max-w-full rounded-full border border-brand bg-white/60 px-4 py-2 text-[14px] font-bold wrap-anywhere text-brand hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2">
                  {reply}
                </button>
              ))}
            </div>
          )}
          {turn.status === "restored" && turn.unsent && (
            <p className="text-[14px] text-warn">대화가 바뀌었어요. 최신 답변을 확인한 뒤 다시 보내 주세요.</p>
          )}
          {((turn.status === "failed" && (turn.text || turn.unsent || turn.stock)) ||
            (turn.status === "restored" && turn.unsent)) && (
            <button type="button" onClick={onRetry} className="min-h-11 w-fit rounded-full bg-white/60 px-5 text-[14px] font-bold text-brand hover:bg-white/90">
              다시 시도
            </button>
          )}
          {turn.status === "needs_profile" && (
            <Link href={needsLogin ? "/login" : "/onboarding"} className="flex min-h-11 w-fit items-center rounded-full bg-brand px-5 text-[14px] font-bold text-white hover:bg-brand-hover">
              {needsLogin ? "로그인하기" : "아이 등록하기"}
            </Link>
          )}
          {chat.activeConditions.length > 0 && (
            <ul aria-label="현재 적용 중인 조건" className="flex flex-wrap gap-1.5">
              {chat.activeConditions.map((condition) => (
                <li key={condition} className="rounded-full bg-white/60 px-3 py-1.5 text-[13px] font-bold text-brand">{condition}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
