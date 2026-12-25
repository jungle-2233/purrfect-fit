"use client";

import { getDisplayPetName, getSectionSummary, getStackHeaderCopy } from "../onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft, OnboardingNeed } from "../types";
import { AllergySectionBody } from "./AllergySectionBody";
import styles from "./onboarding.module.css";
import { PhotoSectionBody } from "./PhotoSectionBody";
import { SizeSectionBody } from "./SizeSectionBody";

interface FocusStackProps {
  draft: OnboardingDraft;
  photoError: string | null;
  saveError: string | null;
  onBackToNeeds: () => void;
  onSelectSection: (need: OnboardingNeed) => void;
  onFinishSection: (need: OnboardingNeed) => void;
  onPickSizeTier: (index: number) => void;
  onChangeExactKg: (kg: number) => void;
  onClearSize: () => void;
  onToggleIngredient: (ingredient: string) => void;
  onAddCustomIngredient: (ingredient: string) => void;
  onRemoveCustomIngredient: (ingredient: string) => void;
  onSetAllergyChoice: (choice: OnboardingAllergyChoice) => void;
  onChangeDiscomfortNote: (note: string) => void;
  onSelectPhoto: (file: File) => void;
  onClearPhoto: () => void;
  onFinishAll: () => void;
}

function getSectionTitle(petName: string, need: OnboardingNeed): string {
  if (need === "size") return `${petName} 크기`;
  if (need === "allergy") return "피하는 재료 · 메모";
  return "옷 미리 입혀보기 (사진)";
}

export function FocusStack(props: FocusStackProps) {
  const { draft } = props;
  const petName = getDisplayPetName(draft.name);

  function isLastSection(need: OnboardingNeed): boolean {
    return draft.needs.every((item) => item === need || draft.doneSections[item]);
  }

  return (
    <div>
      <div className="mb-1.5 text-center">
        <button
          type="button"
          onClick={props.onBackToNeeds}
          className="mb-1.5 cursor-pointer text-[13px] font-semibold text-foreground-muted/70 transition hover:text-foreground"
        >
          ‹ 항목 다시 고르기
        </button>
        <h1 className="text-[22px] font-black tracking-[-0.03em] text-foreground">
          {getStackHeaderCopy(petName, draft.needs.length)}
        </h1>
      </div>

      <div className="mt-[18px] flex flex-col gap-2.5">
        {draft.needs.map((need) => {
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
                        isLast={isLastSection("size")}
                        onPickTier={props.onPickSizeTier}
                        onChangeExactKg={props.onChangeExactKg}
                        onClear={() => {
                          props.onClearSize();
                          props.onFinishSection("size");
                        }}
                        onNext={() => props.onFinishSection("size")}
                      />
                    )}

                    {need === "allergy" && (
                      <AllergySectionBody
                        draft={draft}
                        isLast={isLastSection("allergy")}
                        onToggleIngredient={props.onToggleIngredient}
                        onAddCustomIngredient={props.onAddCustomIngredient}
                        onRemoveCustomIngredient={props.onRemoveCustomIngredient}
                        onSetChoice={props.onSetAllergyChoice}
                        onChangeNote={props.onChangeDiscomfortNote}
                        onSkip={() => {
                          props.onSetAllergyChoice("unknown");
                          props.onChangeDiscomfortNote("");
                          props.onFinishSection("allergy");
                        }}
                        onNext={() => props.onFinishSection("allergy")}
                      />
                    )}

                    {need === "photo" && (
                      <PhotoSectionBody
                        photoUrl={draft.photoUrl}
                        photoError={props.photoError}
                        isLast={isLastSection("photo")}
                        onSelectPhoto={props.onSelectPhoto}
                        onSkip={() => {
                          props.onClearPhoto();
                          props.onFinishSection("photo");
                        }}
                        onNext={() => props.onFinishSection("photo")}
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

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12.5px] text-foreground-muted/75">
          모르는 항목은 비워둔 채 넘겨도 돼요.
        </span>
        <button
          type="button"
          onClick={props.onFinishAll}
          className="cursor-pointer text-[13px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 transition hover:text-foreground hover:decoration-foreground"
        >
          이대로 마무리하기
        </button>
      </div>
    </div>
  );
}
