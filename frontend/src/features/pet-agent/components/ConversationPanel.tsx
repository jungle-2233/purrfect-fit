"use client";

import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { ConversationNotice } from "../hooks/useRecommendationWorkspace";
import type { ChatMessage } from "../types";

export interface ConversationPanelProps {
  prompt: string;
  inputRef: RefObject<HTMLInputElement | null>;
  lastNotice: ConversationNotice | null;
  liveConversation?: { previousMessages: ChatMessage[]; activeConditions: string[] };
  inputText: string;
  onChangeInput: (value: string) => void;
  onSend: () => void;
  isSending: boolean;
  onRetry?: () => void;
  /** 입력칸 위에 보여 줄 지금 입은 옷 */
  wornProduct: ReactNode;
}

const USER_BUBBLE = "ml-auto w-fit max-w-[92%] wrap-anywhere rounded-[18px] rounded-br-[4px] bg-brand-soft px-4 py-2 text-[13px] font-medium text-brand";
const REPLY_BUBBLE = "shadow-pawfit-sm rounded-[18px] border border-surface-border bg-surface px-4 py-3 wrap-anywhere";

const INTENT_LABELS: Record<ConversationNotice["intent"], string> = {
  search: "찾기",
  modify_condition: "조건 수정",
  question_or_hypothetical: "질문",
  missing_info: "확인 필요",
  ai_failure: "다시 시도",
};

type ReplyProps = Pick<ConversationPanelProps, "lastNotice" | "isSending" | "onRetry"> & { conditions: string[] };

function DogReply({ lastNotice, isSending, onRetry, conditions }: ReplyProps) {
  const intent = lastNotice?.intent;
  const tone = intent === "ai_failure" ? "bg-danger-soft text-danger"
    : intent === "missing_info" || intent === "question_or_hypothetical" ? "bg-warn-soft text-warn"
      : "bg-brand-soft text-brand";

  return (
    <div className={`relative space-y-1 ${REPLY_BUBBLE}`}>
      {intent && !isSending && (
        <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}>
          {INTENT_LABELS[intent]}
        </span>
      )}
      <p role="status" className={`font-bold leading-snug text-foreground ${lastNotice ? "text-[14px]" : "text-[15px]"}`}>
        {lastNotice?.replyMessage ?? "필요한 걸 말해 주면 같이 골라 볼게요."}
      </p>
      {!lastNotice && (
        <p className="text-xs font-medium text-foreground-muted">
          예: 산책 옷 찾아줘 · 대화는 프로필에 저장하지 않아요
        </p>
      )}
      {conditions.length > 0 && (
        <ul aria-label="현재 적용 중인 조건" className="flex flex-wrap gap-1.5 pt-1">
          {conditions.map((condition) => (
            <li key={condition} className="rounded-full bg-surface-muted px-2.5 py-1 text-[11px] font-bold text-brand">{condition}</li>
          ))}
        </ul>
      )}
      {lastNotice?.followUpQuestion && <p className="text-xs font-medium text-warn">{lastNotice.followUpQuestion}</p>}
      {onRetry && <button type="button" className="min-h-8 text-xs font-bold text-brand" onClick={onRetry}>다시 시도</button>}
      <svg viewBox="0 0 22 13" width={22} height={13} aria-hidden
        className="pointer-events-none absolute -bottom-[13px] left-[59%] fill-surface stroke-surface-border">
        <path d="M0 0H22L11 12Z" stroke="none" />
        <path d="M0 0.5L11 12L22 0.5" fill="none" />
      </svg>
    </div>
  );
}

export function ConversationPanel({
  prompt, inputRef, lastNotice, liveConversation, inputText, onChangeInput, onSend, isSending, onRetry, wornProduct,
}: ConversationPanelProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const shouldFollowLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const previousMessages = liveConversation?.previousMessages ?? [];
  const activeConditions = liveConversation?.activeConditions ?? [];

  useLayoutEffect(() => {
    if (!lastNotice) shouldFollowLatest.current = true;
    const viewport = viewportRef.current;
    if (viewport && shouldFollowLatest.current) viewport.scrollTop = viewport.scrollHeight;
  }, [lastNotice, previousMessages.length, isSending]);

  function goToLatest() {
    shouldFollowLatest.current = true;
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    setShowLatest(false);
  }

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending || !inputText.trim()) return;
    goToLatest();
    onSend();
  }

  return (
    <>
      <section aria-label="대화" className="relative z-10 shrink-0">
        <div
          ref={viewportRef}
          role="region"
          aria-label="현재 대화"
          tabIndex={0}
          onScroll={(event) => {
            const viewport = event.currentTarget;
            const nearBottom = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 24;
            shouldFollowLatest.current = nearBottom;
            setShowLatest(!nearBottom);
          }}
          className="-mx-2 max-h-48 space-y-2 overflow-y-auto overscroll-contain px-2 pb-4 pt-1 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {previousMessages.map((message, index) => (
            <div key={index} className={message.role === "user" ? USER_BUBBLE : `${REPLY_BUBBLE} w-fit max-w-[92%] text-sm`}>
              <span className="sr-only">{message.role === "user" ? "보호자: " : "펫 에이전트: "}</span>
              {message.text}
            </div>
          ))}
          {lastNotice && <div className={USER_BUBBLE}><span className="sr-only">보호자: </span>{lastNotice.userText}</div>}
          <DogReply conditions={activeConditions} lastNotice={lastNotice} isSending={isSending} onRetry={onRetry && (() => {
            goToLatest();
            onRetry();
          })} />
        </div>
        {showLatest && lastNotice && (
          <button
            type="button"
            className="shadow-pawfit-sm absolute bottom-2 right-4 min-h-9 rounded-full border border-surface-border bg-white px-3 text-xs font-bold text-brand"
            onClick={() => {
              goToLatest();
              viewportRef.current?.focus({ preventScroll: true });
            }}
          >
            최신 답변 ↓
          </button>
        )}
      </section>

      <div className="shadow-pawfit-sm mb-2 shrink-0 rounded-[18px] border border-surface-border bg-[#fffcfa] p-3 max-lg:order-[-1] lg:order-2 lg:mb-0 lg:mt-1">
        {wornProduct}
        <form onSubmit={submitMessage} className="flex h-[42px] items-center gap-2 rounded-[12px] bg-surface-muted pl-[14px] pr-1 focus-within:ring-2 focus-within:ring-brand">
          <input
            ref={inputRef}
            aria-label={prompt}
            type="text"
            value={inputText}
            onChange={(event) => onChangeInput(event.target.value)}
            placeholder={prompt}
            className="min-w-0 flex-1 bg-transparent text-[16px] font-medium lg:text-[13px] text-foreground outline-none placeholder:text-foreground-muted"
          />
          <button type="submit" aria-label="전송" disabled={isSending || !inputText.trim()}
            className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-brand transition hover:bg-brand-hover disabled:opacity-60">
            <img src="/figma-1223/icon-arrow-up.svg" alt="" width={20} height={20} />
          </button>
        </form>
      </div>
    </>
  );
}
