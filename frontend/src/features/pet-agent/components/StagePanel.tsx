"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import type { DogProfile } from "@/entities/pet/types";
import type { ConversationNotice } from "../hooks/useRecommendationWorkspace";
import { toDogSize } from "../dogSize";
import type { ChatMessage } from "../types";
import { PetProfileCard } from "./PetProfileCard";
import { PetStage } from "./PetStage";

const INTENT_LABELS: Record<ConversationNotice["intent"], string> = {
  search: "찾기",
  modify_condition: "조건 수정",
  question_or_hypothetical: "질문",
  missing_info: "확인 필요",
  ai_failure: "다시 시도",
};

interface StagePanelProps {
  activePet: DogProfile | null;
  profileNotice: string | null;
  lastNotice: ConversationNotice | null;
  liveConversation?: { previousMessages: ChatMessage[]; activeConditions: string[] };
  inputText: string;
  onChangeInput: (value: string) => void;
  onSend: () => void;
  isSending: boolean;
  onRetry?: () => void;
  onStartNewChat?: () => void;
  stageRef: RefObject<HTMLDivElement | null>;
}

export function StagePanel({
  activePet,
  profileNotice,
  lastNotice,
  liveConversation,
  inputText,
  onChangeInput,
  onSend,
  isSending,
  onRetry,
  onStartNewChat,
  stageRef,
}: StagePanelProps) {
  const [showProfile, setShowProfile] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const latestUserText = lastNotice?.userText;
  const latestReply = lastNotice?.replyMessage;
  const messageCount = liveConversation?.previousMessages.length;
  const prompt = activePet ? `${activePet.name}에게 말하기` : "펫 에이전트에게 말하기";

  useEffect(() => {
    const viewport = conversationRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [latestUserText, latestReply, messageCount]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSend();
  };

  return (
    <aside className="relative flex w-full flex-col lg:min-h-(--column-height) xl:w-[468px]">
      <div className="mb-2 flex h-[28px] items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="truncate text-[24px] font-black leading-none text-foreground">
            {activePet ? activePet.name : "아이 미선택"}
          </h2>
          {onStartNewChat && (
            <button
              type="button"
              onClick={() => {
                onStartNewChat();
                inputRef.current?.focus();
              }}
              className="min-h-7 shrink-0 whitespace-nowrap text-[13px] font-bold text-brand hover:underline"
            >
              새 대화
            </button>
          )}
        </div>
        {activePet && <button
          type="button"
          onClick={() => setShowProfile((prev) => !prev)}
          className="shrink-0 text-[13px] font-bold text-brand hover:underline"
        >
          {showProfile ? "프로필 닫기 ×" : "프로필 보기 ›"}
        </button>}
      </div>

      {showProfile && activePet && <PetProfileCard activePet={activePet} />}
      {profileNotice && <p role="status" className="mb-2 text-xs text-foreground-muted">{profileNotice}</p>}

      <div
        ref={liveConversation ? conversationRef : undefined}
        role={liveConversation ? "region" : undefined}
        aria-label={liveConversation ? "현재 대화" : undefined}
        tabIndex={liveConversation ? 0 : undefined}
        className={liveConversation ? "mb-1 max-h-52 overflow-y-auto overscroll-contain px-1" : undefined}
      >
        {liveConversation && liveConversation.activeConditions.length > 0 && (
          <div className="sticky top-0 z-20 mb-2 flex flex-wrap items-baseline gap-x-2 rounded-xl border border-surface-border bg-surface px-3 py-2 text-[12px]">
            <strong className="text-brand">현재 적용 중</strong>
            <span className="min-w-0 break-words text-foreground-muted">
              {liveConversation.activeConditions.join(" · ")}
            </span>
          </div>
        )}
        {liveConversation?.previousMessages.map((message, index) => (
          <div key={index} className={`mb-2 max-w-[92%] break-words rounded-2xl px-4 py-2 text-[13px] ${
            message.role === "user" ? "ml-auto bg-brand-soft text-brand" : "border border-surface-border bg-surface"
          }`}>
            <span className="sr-only">{message.role === "user" ? "보호자: " : "펫 에이전트: "}</span>
            {message.text}
          </div>
        ))}
      {lastNotice && (
        <div className="mb-2 ml-auto max-w-[92%] rounded-bl-[18px] rounded-br-[4px] rounded-tl-[18px] rounded-tr-[18px] bg-brand-soft px-4 py-2 text-[13px] font-medium text-brand">
          {lastNotice.userText}
        </div>
      )}

      <div className="shadow-pawfit-sm relative z-10 mb-1 rounded-[18px] border border-surface-border bg-surface px-4 py-3">
        {lastNotice ? (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  lastNotice.intent === "ai_failure"
                    ? "bg-danger-soft text-danger"
                    : lastNotice.intent === "question_or_hypothetical" || lastNotice.intent === "missing_info"
                      ? "bg-warn-soft text-warn"
                      : "bg-brand-soft text-brand"
                }`}
              >
                {INTENT_LABELS[lastNotice.intent]}
              </span>
            </div>
            <p role="status" className="text-[14px] font-bold leading-snug text-foreground">
              {lastNotice.replyMessage}
            </p>
            {lastNotice.followUpQuestion && (
              <p className="text-[12px] font-medium text-warn">{lastNotice.followUpQuestion}</p>
            )}
            {onRetry && (
              <button type="button" className="text-xs font-bold text-brand" onClick={onRetry}>
                다시 시도
              </button>
            )}
          </div>
        ) : (
          <p className="text-[16px] font-bold leading-snug text-foreground">
            필요한 걸 말해 주면 같이 골라 볼게요.
          </p>
        )}
        {/* 말풍선 꼬리: 말풍선 테두리와 이어지도록 양옆에만 선을 긋는다. */}
        {!liveConversation && <svg
          viewBox="0 0 22 13"
          width={22}
          height={13}
          aria-hidden
          className="pointer-events-none absolute -bottom-[13px] left-[275px] fill-surface stroke-surface-border"
        >
          <path d="M0 0H22L11 12Z" stroke="none" />
          <path d="M0 0.5L11 12L22 0.5" fill="none" />
        </svg>}
      </div>
      </div>

      <PetStage size={toDogSize(activePet)} stageRef={stageRef} />

      <div className="shadow-pawfit-sm mt-1 rounded-[18px] border border-surface-border bg-[#fffcfa] p-3">
        <p className="mb-2 px-1 text-[12px] font-medium text-foreground-muted">
          예: 우리 아이 산책 옷 찾아줘. 대화 내용은 등록 프로필에 저장하지 않아요.
        </p>

        <form
          onSubmit={handleSubmit}
          className="flex h-[42px] items-center gap-2 rounded-[12px] bg-surface-muted pl-[14px] pr-1"
        >
          <input
            ref={inputRef}
            aria-label={prompt}
            type="text"
            value={inputText}
            onChange={(event) => onChangeInput(event.target.value)}
            placeholder={prompt}
            className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-foreground outline-none placeholder:text-foreground-muted"
          />
          <button
            type="submit"
            aria-label="전송"
            disabled={isSending || !inputText.trim()}
            className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-brand transition hover:bg-brand-hover"
          >
            <img src="/figma-1223/icon-arrow-up.svg" alt="" width={20} height={20} />
          </button>
        </form>
      </div>
    </aside>
  );
}
