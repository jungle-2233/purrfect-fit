"use client";

import { SIZE_TIERS } from "../onboardingModel";
import type { OnboardingDraft } from "../types";

interface SizeSectionProps {
  draft: OnboardingDraft;
  isLast: boolean;
  onPickTier: (index: number) => void;
  onChangeExactKg: (kg: number) => void;
  onClear: () => void;
  onNext: () => void;
}

export function SizeSectionBody({
  draft,
  isLast,
  onPickTier,
  onChangeExactKg,
  onClear,
  onNext,
}: SizeSectionProps) {
  return (
    <div>
      <p className="mb-3.5 text-[13.5px] text-foreground-muted">
        대략 구간만 골라도 되고, 정확한 몸무게를 알면 아래 슬라이더로 맞춰주세요.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SIZE_TIERS.map((tier, index) => (
          <button
            key={tier.key}
            type="button"
            onClick={() => onPickTier(index)}
            className={`cursor-pointer rounded-[12px] border-[1.5px] px-2 py-3 text-center transition ${
              draft.sizeTierIdx === index
                ? "border-brand bg-personalized"
                : "border-surface-border bg-white hover:border-brand"
            }`}
          >
            <div className="text-[13.5px] font-extrabold text-foreground">{tier.label}</div>
            <div className="mt-0.5 text-[11.5px] font-semibold text-foreground-muted">{tier.rangeLabel}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-[12px] border border-[#f0e9e3] bg-surface px-4 pb-3 pt-3.5">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-bold text-foreground-muted">상세 몸무게 (선택)</span>
          {draft.exactKg !== null ? (
            <span className="text-[17px] font-black tabular-nums text-brand">
              {draft.exactKg.toFixed(1)} kg
            </span>
          ) : (
            <span className="text-[12px] font-semibold text-foreground-muted/70">
              슬라이더를 움직이면 상세 무게로 저장돼요
            </span>
          )}
        </div>
        <input
          type="range"
          min={1}
          max={30}
          step={0.5}
          value={Math.min(30, draft.sliderDisplayKg)}
          onChange={(event) => onChangeExactKg(Number(event.target.value))}
          aria-label="상세 몸무게"
          className="w-full cursor-pointer accent-brand"
        />
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-foreground-muted/70">
          <span>1kg</span>
          <span>5kg</span>
          <span>10kg</span>
          <span>15kg</span>
          <span>30kg+</span>
        </div>
      </div>

      <div className="mt-[18px] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onClear}
          className="cursor-pointer text-[13px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 hover:text-foreground"
        >
          잘 모르겠어요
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
