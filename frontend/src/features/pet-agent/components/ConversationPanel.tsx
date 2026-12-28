"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import type { ConversationNotice } from "../hooks/useRecommendationWorkspace";
import type { ChatMessage } from "../types";

export interface ConversationPanelProps {
  prompt: string;
  lastNotice: ConversationNotice | null;
  liveConversation?: { previousMessages: ChatMessage[]; activeConditions: string[] };
  inputText: string;
  onChangeInput: (value: string) => void;
  onSend: () => void;
  isSending: boolean;
  onRetry?: () => void;
  onStartNewChat?: () => void;
}

const REPLY_BUBBLE = "w-fit max-w-[92%] wrap-break-word rounded-xl rounded-bl-sm bg-surface-muted px-3 py-2 text-[13px]";
const USER_BUBBLE = "ml-auto w-fit max-w-[92%] wrap-break-word rounded-xl rounded-br-sm bg-brand-soft px-3 py-2 text-[13px] text-brand";

function ConversationMenu({ onStartNewChat }: { onStartNewChat: () => void }) {
  const menuRef = useRef<HTMLDetailsElement>(null);

  return (
    <details
      ref={menuRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary
        aria-label="대화 메뉴"
        title="대화 메뉴"
        className="grid size-11 cursor-pointer list-none place-items-center rounded-lg text-xl text-brand hover:bg-surface-muted [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden>⋯</span>
      </summary>
      <div className="shadow-pawfit-sm absolute right-0 top-full z-30 rounded-xl border border-surface-border bg-white p-1">
        <button
          type="button"
          className="min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-bold text-brand hover:bg-surface-muted"
          onClick={() => {
            if (menuRef.current) menuRef.current.open = false;
            onStartNewChat();
          }}
        >
          새 대화 시작
        </button>
      </div>
    </details>
  );
}

export function ConversationPanel({
  prompt, lastNotice, liveConversation, inputText, onChangeInput, onSend, isSending, onRetry, onStartNewChat,
}: ConversationPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const replyRef = useRef<HTMLDivElement>(null);
  const shouldFollowLatest = useRef(true);
  const previousSending = useRef(false);
  const [showLatest, setShowLatest] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const previousMessages = liveConversation?.previousMessages ?? [];
  const activeConditions = liveConversation?.activeConditions ?? [];
  const latestUserText = lastNotice?.userText;
  const latestReply = lastNotice?.replyMessage;
  const messageCount = previousMessages.length;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && shouldFollowLatest.current) viewport.scrollTop = viewport.scrollHeight;

    // Only a newly arrived reply moves. Restored history and the composer stay still.
    const replyArrived = previousSending.current && !isSending && latestReply;
    previousSending.current = isSending;
    if (replyArrived && !reducedMotion) {
      replyRef.current?.animate(
        [{ opacity: 0.65, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 155, easing: "ease-out" },
      );
    }
  }, [latestUserText, latestReply, messageCount, isSending, reducedMotion]);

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
    <section aria-label="대화" className="mt-3 shrink-0 rounded-2xl border border-surface-border bg-surface lg:order-2">
      <div className="flex h-12 items-center justify-between px-3">
        <h3 className="text-sm font-bold text-foreground">대화</h3>
        {onStartNewChat && (
          <ConversationMenu onStartNewChat={() => {
            goToLatest();
            onStartNewChat();
            inputRef.current?.focus({ preventScroll: true });
          }} />
        )}
      </div>

      <div className="flex h-10 items-center gap-2 border-y border-surface-border bg-surface-muted px-3 text-xs">
        {activeConditions.length > 0 ? (
          <>
            <strong className="shrink-0 text-brand">현재 적용 중</strong>
            <span className="max-h-full min-w-0 overflow-y-auto wrap-break-word text-foreground-muted">
              {activeConditions.join(" · ")}
            </span>
          </>
        ) : (
          <span className="text-foreground-muted">대화 내용은 등록 프로필에 저장하지 않아요.</span>
        )}
      </div>

      <div className="relative">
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
          className="h-44 space-y-2 overflow-y-auto overscroll-contain bg-white p-3 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {previousMessages.map((message, index) => (
            <div key={index} className={message.role === "user" ? USER_BUBBLE : REPLY_BUBBLE}>
              <span className="sr-only">{message.role === "user" ? "보호자: " : "펫 에이전트: "}</span>
              {message.text}
            </div>
          ))}
          {lastNotice && (
            <div className={USER_BUBBLE}><span className="sr-only">보호자: </span>{lastNotice.userText}</div>
          )}
          <div ref={replyRef} className={REPLY_BUBBLE}>
            <p role="status" className={isSending ? "text-foreground-muted" : undefined}>
              {lastNotice?.replyMessage ?? "어떤 옷을 찾아볼까요? 예: 우리 아이 산책 옷 찾아줘."}
            </p>
            {lastNotice?.followUpQuestion && (
              <p className="mt-1 text-warn">{lastNotice.followUpQuestion}</p>
            )}
            {onRetry && (
              <button
                type="button"
                className="mt-1 min-h-8 font-bold text-brand underline underline-offset-2"
                onClick={() => {
                  goToLatest();
                  onRetry();
                }}
              >
                다시 시도
              </button>
            )}
          </div>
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
      </div>

      <form onSubmit={submitMessage} className="flex gap-2 border-t border-surface-border p-2">
        <input
          ref={inputRef}
          aria-label={prompt}
          type="text"
          value={inputText}
          onChange={(event) => onChangeInput(event.target.value)}
          placeholder={prompt}
          className="min-w-0 flex-1 rounded-xl border border-surface-border bg-white px-3 text-sm text-foreground placeholder:text-foreground-muted focus-visible:outline-2 focus-visible:outline-brand"
        />
        <button
          type="submit"
          aria-label="전송"
          disabled={isSending || !inputText.trim()}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand motion-safe:transition-colors hover:bg-brand-hover disabled:opacity-60"
        >
          <img src="/figma-1223/icon-arrow-up.svg" alt="" width={20} height={20} />
        </button>
      </form>
    </section>
  );
}
