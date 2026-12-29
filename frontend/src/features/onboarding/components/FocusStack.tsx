"use client";

import type { ReactNode } from "react";
import { getDisplayPetName, getSectionSummary, NEED_ORDER, nextSection, sectionError } from "../onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft, OnboardingNeed } from "../types";
import { AllergySectionBody } from "./AllergySectionBody";
import styles from "./onboarding.module.css";
import { SizeSectionBody } from "./SizeSectionBody";

interface FocusStackProps {
  draft: OnboardingDraft;
  /** 빠진 것을 알려야 하는 항목 */
  askedSections: OnboardingNeed[];
  isBusy: boolean;
  saveError: ReactNode;
  onBackToPhoto: () => void;
  onSelectSection: (need: OnboardingNeed) => void;
  onFinishSection: (need: OnboardingNeed) => void;
  onPickSizeTier: (index: number) => void;
  onChangeWeight: (text: string) => void;
  onToggleIngredient: (ingredient: string) => void;
  onAddCustomIngredient: (ingredient: string) => void;
  onRemoveCustomIngredient: (ingredient: string) => void;
  onSetAllergyChoice: (choice: OnboardingAllergyChoice) => void;
  onChangeDiscomfortNote: (note: string) => void;
}

function getSectionTitle(petName: string, need: OnboardingNeed): string {
  return need === "size" ? `${petName} 크기` : "피하는 재료 · 메모";
}

export function FocusStack(props: FocusStackProps) {
  const { draft } = props;
  const petName = getDisplayPetName(draft.name);

  return (
    <div>
      <div className="mb-1.5 text-center">
        <button
          type="button"
          onClick={props.onBackToPhoto}
          className="mb-1.5 cursor-pointer text-[13px] font-semibold text-foreground-muted/70 transition hover:text-foreground"
        >
          ‹ 사진 다시 보기
        </button>
        <h1 className="text-[22px] font-black tracking-[-0.03em] text-foreground">
          {petName}, 이 두 가지만 알려주세요
        </h1>
        <p className="mt-1.5 text-[13.5px] text-foreground-muted">둘 다 답해야 맞는 옷과 간식을 골라드릴 수 있어요.</p>
      </div>

      <div className="mt-[18px] flex flex-col gap-2.5">
        {NEED_ORDER.map((need) => {
          const error = props.askedSections.includes(need) ? sectionError(draft, need) : null;
          const isLast = nextSection(draft, need) === undefined;
          const isOpen = draft.activeSection === need;
          const isDone = Boolean(draft.doneSections[need]);
          const itemClass = isOpen
            ? "border-brand bg-white shadow-[0_14px_32px_rgba(74,47,39,0.08)]"
            : isDone
              ? "border-surface-border bg-white/95"
              : "border-surface-border bg-surface opacity-75 hover:border-[#c8b8ab] hover:opacity-100";
          const dotClass = isOpen ? "bg-[#c47d54]" : isDone ? "bg-safe" : "bg-[#d6cbc3]";

          return (
            <section
              key={need}
              className={`overflow-hidden rounded-[16px] border-[1.5px] transition ${itemClass}`}
            >
              <button
                type="button"
                onClick={() => props.onSelectSection(need)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-[22px] py-4 text-left"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={`size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                  <span className="text-[16px] font-extrabold tracking-[-0.02em] text-foreground">
                    {getSectionTitle(petName, need)}
                  </span>
                </span>
                <span className="shrink-0 truncate text-[12.5px] font-semibold text-foreground-muted">
                  {isOpen ? "작성 중" : getSectionSummary(draft, need)}
                </span>
              </button>

              <div
                className={`${styles.accordion} ${isOpen ? styles.accordionOpen : ""}`}
                aria-hidden={!isOpen}
                inert={!isOpen}
              >
                <div className={styles.accordionInner}>
                  <div className="px-[22px] pb-[22px] pt-1">
                    {need === "size" && (
                      <SizeSectionBody
                        draft={draft}
                        isLast={isLast}
                        isBusy={props.isBusy}
                        error={error}
                        onPickTier={props.onPickSizeTier}
                        onChangeWeight={props.onChangeWeight}
                        onNext={() => props.onFinishSection("size")}
                      />
                    )}

                    {need === "allergy" && (
                      <AllergySectionBody
                        draft={draft}
                        isLast={isLast}
                        isBusy={props.isBusy}
                        error={error}
                        onToggleIngredient={props.onToggleIngredient}
                        onAddCustomIngredient={props.onAddCustomIngredient}
                        onRemoveCustomIngredient={props.onRemoveCustomIngredient}
                        onSetChoice={props.onSetAllergyChoice}
                        onChangeNote={props.onChangeDiscomfortNote}
                        onNext={() => props.onFinishSection("allergy")}
                      />
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {props.saveError && (
        <p role="alert" className="mt-3 text-center text-[13px] font-semibold text-danger">
          {props.saveError}
        </p>
      )}
    </div>
  );
}
