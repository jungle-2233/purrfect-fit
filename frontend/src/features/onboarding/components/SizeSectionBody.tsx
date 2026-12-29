"use client";

import { SIZE_TIERS } from "../onboardingModel";
import type { OnboardingDraft } from "../types";
import { SectionFooter } from "./SectionFooter";

interface SizeSectionProps {
  draft: OnboardingDraft;
  isLast: boolean;
  isBusy: boolean;
  error: string | null;
  onPickTier: (index: number) => void;
  onChangeWeight: (text: string) => void;
  onNext: () => void;
}

export function SizeSectionBody({
  draft,
  isLast,
  isBusy,
  error,
  onPickTier,
  onChangeWeight,
  onNext,
}: SizeSectionProps) {
  return (
    <div>
      <p className="mb-3.5 text-[13.5px] text-foreground-muted">
        정확한 몸무게(kg)를 꼭 알려주세요. 구간을 고르면 슬라이더가 가까운 곳으로 가요.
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
        <div className="mb-3 flex items-center justify-between gap-2">
          <label htmlFor="onboarding-weight" className="text-[12px] font-bold text-foreground-muted">
            몸무게 (필수)
          </label>
          <span
            className={`flex items-baseline gap-1 border-b-[1.5px] focus-within:border-brand ${
              error ? "border-danger" : "border-[#d4c8be]"
            }`}
          >
            <input
              id="onboarding-weight"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={6}
              value={draft.weightText}
              placeholder="예: 4.25"
              aria-required
              aria-invalid={error !== null}
              aria-describedby="onboarding-weight-error"
              onChange={(event) => onChangeWeight(event.target.value)}
              className="w-[92px] bg-transparent py-1 text-right text-[17px] font-black tabular-nums text-brand placeholder:text-[14px] placeholder:font-medium placeholder:text-foreground-muted/65 focus:outline-none"
            />
            <span className="text-[13px] font-bold text-foreground-muted">kg</span>
          </span>
        </div>
        <input
          type="range"
          min={1}
          max={30}
          step={0.5}
          value={Math.min(30, draft.sliderDisplayKg)}
          onChange={(event) => onChangeWeight(event.target.value)}
          aria-label="몸무게 슬라이더"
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

      <SectionFooter id="onboarding-weight-error" error={error} isLast={isLast} isBusy={isBusy} onNext={onNext} />
    </div>
  );
}
