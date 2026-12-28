"use client";

import { useRef, type FormEvent } from "react";
import Link from "next/link";
import { useOnboardingFlow } from "../hooks/useOnboardingFlow";
import { useScreenTransition } from "../hooks/useScreenTransition";
import { buildClosingCopy, getDisplayPetName } from "../onboardingModel";
import type { OnboardingClosingCopy } from "../types";
import { FocusStack } from "./FocusStack";
import { NeedCards } from "./NeedCards";
import styles from "./onboarding.module.css";
import { PawGradientMark } from "./PawGradientMark";
import { PhotoFirstStep } from "./PhotoFirstStep";

export function OnboardingFlow({ order }: { order?: string }) {
  const flow = useOnboardingFlow();
  const { draft } = flow;
  const { displayedScreen: screen, isExiting } = useScreenTransition(flow.screen);
  const petName = getDisplayPetName(draft.name);
  const closingCopy = screen === "done" ? buildClosingCopy(draft) : null;

  const next = order ? "/onboarding?next=" + encodeURIComponent(order) : "/onboarding";
  const saveError = flow.keepForLogin ? (
    <>
      로그인이 필요해요.{" "}
      <Link href={"/login?next=" + encodeURIComponent(next)} onClick={flow.keepForLogin} className="underline">로그인하기</Link>
      <br />
      로그인하면 이 화면으로 돌아와요. 적은 내용은 그대로 있어요.
    </>
  ) : flow.saveError;

  return (
    <main className="relative z-[5] flex flex-1 flex-col items-center justify-start px-6 pb-20 pt-10 sm:pt-16">
      {flow.dialog}
      <div className="mb-3 flex h-7 items-center justify-center">
        {draft.photoConfirmed && (
          <div
            role="status"
            className={`inline-flex items-center gap-1.5 rounded-full border border-[#e7d7c8] bg-personalized px-3 py-1 text-[12px] font-bold text-brand ${styles.screenEnter}`}
          >
            <span className={styles.genDot} aria-hidden="true" />
            3D 모습 준비 중
          </div>
        )}
      </div>

      <PawGradientMark
        tone={flow.screen === "photo-first" ? "photo" : flow.auraTone}
        isLoading={flow.isSaving}
      />

      <div
        key={screen}
        className={`w-full max-w-[680px] ${styles.screenStage} ${isExiting ? styles.screenExit : styles.screenEnter}`}
      >
        {screen === "photo-first" && (
          <PhotoFirstStep
            petName={petName}
            photos={flow.photos}
            onBackToName={() => flow.goToScreen("name")}
            onConfirmPhoto={flow.confirmPhotoAndContinue}
            onSkipPhoto={flow.skipPhotoFirst}
          />
        )}

        {screen === "name" && (
          <NameStep
            name={draft.name}
            onChangeName={flow.updateName}
            onSubmit={flow.submitName}
          />
        )}

        {screen === "bridge" && (
          <BridgeStep petName={petName} onSkipNow={flow.skipBridgeNow} />
        )}

        {screen === "needs" && (
          <NeedCards
            selectedNeeds={draft.needs}
            showPhotoCard={!draft.photoConfirmed}
            onToggleNeed={flow.toggleNeed}
            onBack={() => flow.goToScreen("photo-first")}
            onContinue={flow.enterStack}
            saveError={saveError}
            onSkipToDone={flow.finishAll}
          />
        )}

        {screen === "stack" && (
          <FocusStack
            draft={draft}
            photos={flow.photos}
            saveError={saveError}
            onBackToNeeds={() => flow.goToScreen("needs")}
            onSelectSection={flow.selectSection}
            onFinishSection={flow.finishSection}
            onSkipPhoto={flow.skipPhotoSection}
            onPickSizeTier={flow.pickSizeTier}
            onChangeExactKg={flow.changeExactKg}
            onClearSize={flow.clearSize}
            onToggleIngredient={flow.toggleIngredient}
            onAddCustomIngredient={flow.addCustomIngredient}
            onRemoveCustomIngredient={flow.removeCustomIngredient}
            onSetAllergyChoice={flow.setAllergyChoice}
            onChangeDiscomfortNote={flow.changeDiscomfortNote}
            onFinishAll={flow.finishAll}
          />
        )}

        {screen === "done" && closingCopy && (
          <DoneStep order={order} petName={petName} copy={closingCopy} onRestart={flow.restart} />
        )}
      </div>
    </main>
  );
}

function NameStep({
  name,
  onChangeName,
  onSubmit,
}: {
  name: string;
  onChangeName: (value: string) => void;
  onSubmit: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const canSubmit = name.trim().length > 0;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const domValue = inputRef.current?.value ?? name;
    if (!domValue.trim()) return;
    if (domValue !== name) {
      onChangeName(domValue);
    }
    onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="text-center">
      <div className="text-[26px] font-black leading-[1.42] tracking-[-0.04em] text-foreground sm:text-[34px]">
        우리 아이 이름은
        <br />
        <input
          ref={inputRef}
          type="text"
          value={name}
          maxLength={16}
          autoFocus
          autoComplete="off"
          placeholder="콩이"
          aria-label="우리 아이 이름"
          onChange={(event) => onChangeName(event.target.value)}
          className="mx-1 inline-block w-[130px] border-b-[2.5px] border-foreground bg-transparent px-1 pb-0.5 text-center text-brand placeholder:font-bold placeholder:text-[#d5c9c1] focus:border-[#c47d54] focus:outline-none sm:w-[172px]"
        />
        이에요.
      </div>

      <div className="mt-7 flex items-center justify-center">
        <button
          type="submit"
          disabled={!canSubmit}
          className={`h-[46px] rounded-full px-6 text-[14px] font-bold transition ${
            canSubmit
              ? "cursor-pointer bg-brand text-white hover:bg-brand-hover"
              : "cursor-not-allowed bg-surface-muted text-foreground-muted/60"
          }`}
        >
          다음
        </button>
      </div>
    </form>
  );
}

function BridgeStep({ petName, onSkipNow }: { petName: string; onSkipNow: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSkipNow}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSkipNow();
        }
      }}
      className="cursor-pointer text-center"
    >
      <p className="text-[24px] font-black leading-[1.38] tracking-[-0.035em] text-foreground sm:text-[28px]">
        <span className="text-brand">{petName}</span> 거 고를 때 망설이던 시간,
        <br />
        금방 끝나요.
      </p>
    </div>
  );
}

function DoneStep({
  order,
  petName,
  copy,
  onRestart,
}: {
  petName: string;
  order?: string;
  copy: OnboardingClosingCopy;
  onRestart: () => void;
}) {
  return (
    <div className="text-center">
      <h1 className="text-[24px] font-black leading-[1.38] tracking-[-0.035em] text-foreground sm:text-[30px]">
        {copy.headline}
      </h1>
      <p className="mt-3 text-[15px] leading-[1.55] text-foreground-muted">{copy.note}</p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-5">
        <Link
          href={order ?? "/pet-agent"}
          className="inline-flex h-[46px] items-center rounded-full bg-brand px-6 text-[14px] font-bold text-white transition hover:bg-brand-hover"
        >
          {order ? "주문서로 돌아가기" : petName + " 기준으로 보기"}
        </Link>
        <button
          type="button"
          onClick={onRestart}
          className="cursor-pointer text-[13.5px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 transition hover:text-foreground hover:decoration-foreground"
        >
          처음부터 다시
        </button>
      </div>
    </div>
  );
}
