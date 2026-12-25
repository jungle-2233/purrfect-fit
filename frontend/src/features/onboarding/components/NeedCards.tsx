"use client";

import type { ReactNode } from "react";
import type { OnboardingNeed } from "../types";
import { getNeedsCtaLabel } from "../onboardingModel";

interface NeedCardsProps {
  selectedNeeds: OnboardingNeed[];
  showPhotoCard: boolean;
  saveError: string | null;
  onToggleNeed: (need: OnboardingNeed) => void;
  onBack: () => void;
  onContinue: () => void;
  onSkipToDone: () => void;
}

interface NeedOption {
  key: OnboardingNeed;
  title: string;
  description: string;
  tone: "brand" | "safe" | "warn";
  icon: ReactNode;
}

const NEED_OPTIONS: NeedOption[] = [
  {
    key: "size",
    title: "옷 · 하네스",
    description: "사이즈 실패 줄이고 핏 확인",
    tone: "brand",
    icon: (
      <svg viewBox="0 0 24 24" className="size-[25px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8.5 4.5 5 6.8 3.5 11l3 1.2V19a1.5 1.5 0 0 0 1.5 1.5h8A1.5 1.5 0 0 0 17.5 19v-6.8l3-1.2L19 6.8l-3.5-2.3a3.6 3.6 0 0 1-7 0Z" />
      </svg>
    ),
  },
  {
    key: "allergy",
    title: "간식 · 사료",
    description: "못 먹거나 피할 재료 제외",
    tone: "safe",
    icon: (
      <svg viewBox="0 0 24 24" className="size-[25px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4.5 13h15l-1.3 5a2 2 0 0 1-1.94 1.5H7.74A2 2 0 0 1 5.8 18L4.5 13Z" />
        <path d="M6.8 13a3.2 3.2 0 0 1 3-2.2 3.1 3.1 0 0 1 2.2.9 3.1 3.1 0 0 1 2.2-.9 3.2 3.2 0 0 1 3 2.2" />
        <circle cx="9.8" cy="7.2" r="1.2" />
        <circle cx="14.2" cy="6.6" r="1.2" />
      </svg>
    ),
  },
  {
    key: "photo",
    title: "옷 미리 입혀보기",
    description: "사진 올리면 3D로 사기 전에 확인",
    tone: "warn",
    icon: (
      <svg viewBox="0 0 24 24" className="size-[25px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3.5 19.5 7.7v8.6L12 20.5l-7.5-4.2V7.7L12 3.5Z" />
        <path d="m4.5 7.7 7.5 4.2 7.5-4.2" />
        <path d="M12 11.9v8.6" />
      </svg>
    ),
  },
];

export function NeedCards({
  selectedNeeds,
  showPhotoCard,
  saveError,
  onToggleNeed,
  onBack,
  onContinue,
  onSkipToDone,
}: NeedCardsProps) {
  const count = selectedNeeds.length;
  const visibleOptions = showPhotoCard
    ? NEED_OPTIONS
    : NEED_OPTIONS.filter((option) => option.key !== "photo");

  return (
    <div>
      <div className="text-center">
        <button
          type="button"
          onClick={onBack}
          className="mb-3.5 cursor-pointer text-[13px] font-semibold text-foreground-muted/70 transition hover:text-foreground"
        >
          ‹ 사진 다시 보기
        </button>
        <h1 className="text-[24px] font-black leading-[1.3] tracking-[-0.035em] text-foreground sm:text-[30px]">
          먼저 어떤 걸 볼까요?
        </h1>
        <p className="mt-2 text-[14.5px] leading-[1.5] text-foreground-muted">
          지금 알려준 만큼 딱 맞는 것만 바로 보여드릴게요.
        </p>
      </div>

      <div
        className={`mt-7 grid grid-cols-1 gap-3 ${
          showPhotoCard ? "sm:grid-cols-3" : "mx-auto max-w-[480px] sm:grid-cols-2"
        }`}
      >
        {visibleOptions.map((option) => {
          const isChecked = selectedNeeds.includes(option.key);
          const isSafe = option.tone === "safe";

          const cardClass = isChecked
            ? isSafe
              ? "border-safe bg-[#f2f7f4] shadow-[0_10px_24px_rgba(45,90,67,0.08)]"
              : "border-brand bg-personalized shadow-[0_10px_24px_rgba(74,47,39,0.08)]"
            : "border-surface-border bg-white/90 hover:-translate-y-0.5 hover:border-[#c8b8ab]";

          const iconWrapClass = isChecked
            ? isSafe
              ? "bg-safe text-white"
              : "bg-brand text-white"
            : option.tone === "safe"
              ? "bg-safe-soft text-safe"
              : option.tone === "warn"
                ? "bg-warn-soft text-warn"
                : "bg-surface-muted text-brand";

          const checkClass = isChecked
            ? isSafe
              ? "border-safe bg-safe text-white"
              : "border-brand bg-brand text-white"
            : "border-[#d4c8be] bg-white text-transparent";

          return (
            <button
              key={option.key}
              type="button"
              onClick={() => onToggleNeed(option.key)}
              aria-pressed={isChecked}
              className={`relative flex cursor-pointer flex-col gap-3 rounded-[16px] border-[1.5px] px-4 py-5 text-left backdrop-blur-sm transition ${cardClass}`}
            >
              <span
                className={`absolute right-3.5 top-3.5 flex size-[22px] items-center justify-center rounded-full border-[1.5px] text-[12px] font-black transition ${checkClass}`}
                aria-hidden="true"
              >
                ✓
              </span>
              <span className={`flex size-12 items-center justify-center rounded-[14px] transition ${iconWrapClass}`}>
                {option.icon}
              </span>
              <div>
                <div className="text-[16px] font-black tracking-[-0.02em] text-foreground">
                  {option.title}
                </div>
                <div className="mt-1 text-[12.5px] leading-[1.38] text-foreground-muted">
                  {option.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {saveError && (
        <p role="alert" className="mt-4 text-center text-[13px] font-semibold text-danger">
          {saveError}
        </p>
      )}

      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onSkipToDone}
          className="cursor-pointer text-[13.5px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 transition hover:text-foreground hover:decoration-foreground"
        >
          지금은 여기까지만
        </button>
        <button
          type="button"
          onClick={onContinue}
          disabled={count === 0}
          className={`h-[46px] rounded-full bg-brand px-6 text-[14px] font-bold text-white transition hover:bg-brand-hover ${
            count > 0 ? "cursor-pointer opacity-100" : "pointer-events-none translate-y-1 opacity-0"
          }`}
        >
          {getNeedsCtaLabel(count)}
        </button>
      </div>
    </div>
  );
}
