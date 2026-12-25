"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import { DEFAULT_INGREDIENTS } from "../onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft } from "../types";

interface AllergySectionProps {
  draft: OnboardingDraft;
  isLast: boolean;
  onToggleIngredient: (ingredient: string) => void;
  onAddCustomIngredient: (ingredient: string) => void;
  onRemoveCustomIngredient: (ingredient: string) => void;
  onSetChoice: (choice: OnboardingAllergyChoice) => void;
  onChangeNote: (note: string) => void;
  onSkip: () => void;
  onNext: () => void;
}

export function AllergySectionBody({
  draft,
  isLast,
  onToggleIngredient,
  onAddCustomIngredient,
  onRemoveCustomIngredient,
  onSetChoice,
  onChangeNote,
  onSkip,
  onNext,
}: AllergySectionProps) {
  const [customInput, setCustomInput] = useState("");

  function handleAddIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed) return;
    onAddCustomIngredient(trimmed);
    setCustomInput("");
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-[12px] font-extrabold text-foreground-muted">
        <span>피하는 재료</span>
        <span className="font-semibold text-foreground-muted/70">복수 선택</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {DEFAULT_INGREDIENTS.map((item) => {
          const isSelected = draft.selectedAllergies.includes(item);
          return (
            <button
              key={item}
              type="button"
              onClick={() => onToggleIngredient(item)}
              className={`h-10 cursor-pointer rounded-[10px] border-[1.5px] px-[15px] text-[13.5px] font-bold transition ${
                isSelected
                  ? "border-brand bg-brand text-white"
                  : "border-surface-border bg-white text-foreground hover:border-brand"
              }`}
            >
              {item}
            </button>
          );
        })}

        {draft.customAllergies.map((item) => (
          <span
            key={item}
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#d9c5b5] bg-personalized px-3.5 text-[13.5px] font-bold text-brand"
          >
            {item}
            <button
              type="button"
              aria-label={`${item} 삭제`}
              onClick={() => onRemoveCustomIngredient(item)}
              className="cursor-pointer text-[14px] font-black leading-none"
            >
              ×
            </button>
          </span>
        ))}

        <form
          onSubmit={handleAddIngredient}
          className="inline-flex h-10 items-center rounded-[10px] border-[1.5px] border-dashed border-[#d4c8be] bg-surface pl-3 pr-1.5 transition focus-within:border-solid focus-within:border-brand focus-within:bg-white"
        >
          <input
            type="text"
            value={customInput}
            maxLength={12}
            onChange={(event) => setCustomInput(event.target.value)}
            placeholder="다른 재료"
            className="w-[96px] bg-transparent text-[13px] font-semibold text-foreground placeholder:font-medium placeholder:text-foreground-muted/65 focus:outline-none"
          />
          <button
            type="submit"
            className="h-[26px] cursor-pointer rounded-[7px] bg-personalized px-2.5 text-[11.5px] font-extrabold text-brand hover:bg-brand-soft"
          >
            + 추가
          </button>
        </form>

        <button
          type="button"
          onClick={() => onSetChoice("none")}
          className={`h-10 cursor-pointer rounded-[10px] border-[1.5px] px-[15px] text-[13.5px] font-bold transition ${
            draft.allergyChoice === "none"
              ? "border-foreground bg-foreground text-white"
              : "border-[#ece7e3] bg-[#f8f7f6] text-foreground-muted hover:border-[#c8b8ab]"
          }`}
        >
          딱히 없어요
        </button>

        <button
          type="button"
          onClick={() => onSetChoice("unknown")}
          className={`h-10 cursor-pointer rounded-[10px] border-[1.5px] px-[15px] text-[13.5px] font-bold transition ${
            draft.allergyChoice === "unknown"
              ? "border-foreground bg-foreground text-white"
              : "border-[#ece7e3] bg-[#f8f7f6] text-foreground-muted hover:border-[#c8b8ab]"
          }`}
        >
          잘 모르겠어요
        </button>
      </div>

      <div className="mt-5 border-t border-[#f0eae5] pt-4">
        <div className="mb-1.5 flex items-center justify-between text-[12px] font-extrabold text-foreground-muted">
          <span>먹고 불편했던 점 (선택)</span>
          <span className="font-medium text-foreground-muted/70">편하게 적어주세요</span>
        </div>
        <input
          type="text"
          value={draft.discomfortNote}
          onChange={(event) => onChangeNote(event.target.value)}
          placeholder="예: 닭고기 먹으면 귀를 긁어요, 장이 예민한 편이에요"
          className="w-full border-b-[1.5px] border-[#d4c8be] bg-transparent py-2 text-[14px] font-semibold text-foreground placeholder:font-medium placeholder:text-foreground-muted/65 focus:border-foreground focus:outline-none"
        />
      </div>

      <div className="mt-[18px] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSkip}
          className="cursor-pointer text-[13px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 hover:text-foreground"
        >
          건너뛰기
        </button>
        <button
          type="button"
          onClick={onNext}
          className="h-[38px] cursor-pointer rounded-full bg-foreground px-[18px] text-[13px] font-bold text-white transition hover:bg-brand"
        >
          {isLast ? "완료하기" : "다음 항목 ›"}
        </button>
      </div>
    </div>
  );
}
