"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { MockPetProfile } from "@/entities/pet/types";
import { HOME_QUICK_CHIPS } from "../fixtures/scenarios";
import type { ConversationNotice } from "../hooks/useRecommendationWorkspace";
import type { ProposalScope } from "../types";
import { PetStage } from "./PetStage";

const INTENT_LABELS: Record<ConversationNotice["intent"], string> = {
  search: "찾기",
  modify_condition: "조건 수정",
  question_or_hypothetical: "질문·가정 (조건 미변경)",
  missing_info: "정보 부족 (되묻기)",
  ai_failure: "AI 실패 fallback",
};

interface StagePanelProps {
  activePet: MockPetProfile | null;
  lastNotice: ConversationNotice | null;
  inputText: string;
  onChangeInput: (value: string) => void;
  selectedScope: ProposalScope;
  onChangeScope: (scope: ProposalScope) => void;
  onSend: (overrideText?: string) => void;
}

export function StagePanel({
  activePet,
  lastNotice,
  inputText,
  onChangeInput,
  selectedScope,
  onChangeScope,
  onSend,
}: StagePanelProps) {
  const [showProfile, setShowProfile] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSend();
  };

  return (
    // 높이 632px에서 최대 40px까지 늘려 입력칸을 내린다. 낮은 화면에서는 입력칸이 잘리지 않을 만큼만 늘린다.
    <aside className="relative flex w-full flex-col lg:min-h-[calc(632px+clamp(0px,100vh-740px,40px))] xl:w-[468px]">
      <div className="mb-2 flex h-[28px] items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[24px] font-black leading-none text-foreground">
            {activePet ? activePet.name : "아이 미선택"}
          </h2>
          <Link
            href="/"
            className="rounded-full border border-surface-border bg-surface px-3 py-1 text-[11px] font-bold text-foreground hover:bg-surface-muted"
          >
            ← 홈으로 돌아가기
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setShowProfile((prev) => !prev)}
          className="text-[13px] font-bold text-brand hover:underline"
        >
          {showProfile ? "프로필 닫기 ×" : "프로필 보기 ›"}
        </button>
      </div>

      {showProfile && activePet && (
        <div className="shadow-pawfit-sm mb-3 rounded-[16px] border border-surface-border bg-surface px-4 py-3 text-xs">
          <p className="font-bold text-foreground">
            {activePet.breed} · {activePet.ageYears}살 · {activePet.weightKg}kg
          </p>
          <p className="mt-1 text-foreground-muted">
            가슴 {activePet.chestCm ?? "미확인"}cm · 등 {activePet.backLengthCm ?? "미확인"}cm
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {activePet.confirmedAllergens.length > 0 && (
              <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">
                제외: {activePet.confirmedAllergens.join(", ")}
              </span>
            )}
            {activePet.preferences.map((pref) => (
              <span key={pref} className="rounded-full bg-safe-soft px-2 py-0.5 text-[11px] font-semibold text-safe">
                선호: {pref}
              </span>
            ))}
            {activePet.missingMeasurements.length > 0 && (
              <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn">
                누락: {activePet.missingMeasurements.join(", ")}
              </span>
            )}
          </div>
        </div>
      )}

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
            <p className="text-[14px] font-bold leading-snug text-foreground">
              {lastNotice.replyMessage}
            </p>
            {lastNotice.followUpQuestion && (
              <p className="text-[12px] font-medium text-warn">{lastNotice.followUpQuestion}</p>
            )}
          </div>
        ) : (
          <>
            <p className="text-[16px] font-bold leading-snug text-foreground">
              필요한 걸 말해 주면 같이 골라 볼게요.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {HOME_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => onSend(chip.text)}
                  className="h-[30px] rounded-[15px] bg-[#4a2f27]/9 px-[11px] text-[12px] font-bold text-brand transition hover:bg-[#4a2f27]/16"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </>
        )}
        {/* 말풍선 꼬리: 말풍선 테두리와 이어지도록 양옆에만 선을 긋는다. */}
        <svg
          viewBox="0 0 22 13"
          width={22}
          height={13}
          aria-hidden
          className="pointer-events-none absolute -bottom-[13px] left-[275px] fill-surface stroke-surface-border"
        >
          <path d="M0 0H22L11 12Z" stroke="none" />
          <path d="M0 0.5L11 12L22 0.5" fill="none" />
        </svg>
      </div>

      <PetStage />

      <div className="shadow-pawfit-sm mt-1 rounded-[18px] border border-surface-border bg-[#fffcfa] p-3">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <p className="text-[12px] font-medium text-foreground-muted">
            말해 주면 프로필과 구매 이력을 함께 보고 골라요.
          </p>
          <div className="flex shrink-0 gap-0.5 rounded-full bg-surface-muted p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => onChangeScope("session_only")}
              className={`rounded-full px-2 py-0.5 ${
                selectedScope === "session_only" ? "bg-white text-brand" : "text-foreground-muted"
              }`}
            >
              이번만
            </button>
            <button
              type="button"
              onClick={() => onChangeScope("profile_save")}
              className={`rounded-full px-2 py-0.5 ${
                selectedScope === "profile_save" ? "bg-white text-brand" : "text-foreground-muted"
              }`}
            >
              저장
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex h-[42px] items-center gap-2 rounded-[12px] bg-surface-muted pl-[14px] pr-1"
        >
          <input
            aria-label="콩이에게 말하기"
            type="text"
            value={inputText}
            onChange={(event) => onChangeInput(event.target.value)}
            placeholder="콩이에게 말하기"
            className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-foreground outline-none placeholder:text-foreground-muted"
          />
          <button
            type="submit"
            aria-label="전송"
            className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-brand transition hover:bg-brand-hover"
          >
            <img src="/figma-1223/icon-arrow-up.svg" alt="" width={20} height={20} />
          </button>
        </form>
      </div>
    </aside>
  );
}
