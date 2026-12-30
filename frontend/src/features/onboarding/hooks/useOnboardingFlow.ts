"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/useConfirm";
import { fetchConfirmed, isLoginRequired, PhotoSaveError, saveDogProfile } from "@/entities/pet/api";
import { eraseQuestion } from "@/entities/pet/changes";
import { prepareCustomDog, startCustomDog } from "@/entities/pet/customDog";
import { imagesOf } from "@/entities/pet/images";
import { hugeNumbers } from "@/entities/pet/numberFields";
import { prepareModel, syncPetModel } from "@/entities/pet/petModel";
import { keepOnboarding, keptOnboarding } from "../keptOnboarding";
import {
  applyAddCustomIngredient,
  applyAllergyChoice,
  applyRemoveCustomIngredient,
  applySizeTier,
  applyToggleIngredient,
  applyWeightText,
} from "../onboardingDraft";
import {
  BRIDGE_DURATION_MS,
  buildDogProfileFromDraft,
  createInitialOnboardingDraft,
  keepFailedPhotos,
  nextSection,
  sectionError,
  weightOf,
} from "../onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft, OnboardingNeed, OnboardingScreen } from "../types";
import { useOnboardingPhotos } from "./useOnboardingPhotos";

function getSaveErrorText(error: unknown): string {
  return error instanceof PhotoSaveError
    ? error.message
    : "프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

/** 몸무게가 너무 크거나 저장된 알레르기가 지워질 때 묻는다. 보호자가 취소하면 저장하지 않고 false를 돌려준다. */
async function saveDraft(draft: OnboardingDraft, confirm: ReturnType<typeof useConfirm>["confirm"]): Promise<boolean> {
  const huge = hugeNumbers(buildDogProfileFromDraft(draft, null), null);
  if (huge.length > 0 && !(await confirm(`${huge.join(", ")}가 맞나요?`, "네, 저장할게요"))) return false;
  const confirmed = await fetchConfirmed(
    (latest) => eraseQuestion(buildDogProfileFromDraft(draft, latest), latest, latest),
    (question) => confirm(question, "지우고 저장"),
  );
  if (!confirmed) return false;
  // 사진 일부가 실패하면 여기서 멈춘다. 다시 저장할 때 미리 만들던 3D를 이어서 쓴다.
  const profile = await saveDogProfile(buildDogProfileFromDraft(draft, confirmed.latest), confirmed.latest);
  void syncPetModel(profile.petId, imagesOf(profile)); // 3D는 기다리지 않는다
  void startCustomDog(profile);
  return true;
}

export function useOnboardingFlow() {
  const [screen, setScreen] = useState<OnboardingScreen>(() => keptOnboarding()?.screen ?? "name");
  const [draft, setDraft] = useState<OnboardingDraft>(() => keptOnboarding()?.draft ?? createInitialOnboardingDraft());
  const [askedSections, setAskedSections] = useState<OnboardingNeed[]>([]); // 다음을 눌렀는데 빠진 것이 있던 항목
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const { confirm, dialog } = useConfirm();
  const bridgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { photos, loadSavedProfile } = useOnboardingPhotos(draft, setDraft, {
    isSaving,
    onChange: () => setSaveError(null),
  });

  function clearBridgeTimer() {
    if (bridgeTimerRef.current === null) return;
    clearTimeout(bridgeTimerRef.current);
    bridgeTimerRef.current = null;
  }

  useEffect(() => () => clearBridgeTimer(), []);
  useEffect(() => keepOnboarding(null), []); // 되살린 뒤에는 비워 다음에 열 때 또 나오지 않게 한다.

  function startBridge() {
    clearBridgeTimer();
    setScreen("bridge");
    bridgeTimerRef.current = setTimeout(() => {
      bridgeTimerRef.current = null;
      setScreen("stack");
    }, BRIDGE_DURATION_MS);
  }

  function submitName() {
    if (!draft.name.trim() || !draft.breed) return;
    clearBridgeTimer();
    setScreen("photo-first");
  }

  function skipBridgeNow() {
    clearBridgeTimer();
    setScreen("stack");
  }

  function confirmPhotoAndContinue() {
    if (!photos.checkFront()) return;
    // 기다리지 않는다. 같은 사진으로 저장하면 이 결과를 쓴다. 저장된 사진 그대로면 새로 만들 것이 없다.
    if (draft.changedAngles.length > 0) {
      prepareModel(draft.images);
      prepareCustomDog(draft.images, weightOf(draft));
    }
    setDraft((prev) => ({ ...prev, photoConfirmed: true }));
    startBridge();
  }

  async function finalizeOnboarding(targetDraft: OnboardingDraft) {
    clearBridgeTimer();
    if (!photos.checkFront()) {
      setScreen("photo-first");
      return;
    }
    setSaveError(null);
    setIsSaving(true);

    try {
      if (await saveDraft(targetDraft, confirm)) setScreen("done");
    } catch (error) {
      if (error instanceof PhotoSaveError) setDraft((prev) => keepFailedPhotos(prev, error));
      setSaveError(error);
    } finally {
      setIsSaving(false);
    }
  }

  function finishSection(need: OnboardingNeed) {
    if (photos.isLoading || isSaving) return; // 줄이는 중인 사진이 빠지거나 두 번 저장되지 않게 한다.
    if (sectionError(draft, need)) {
      setAskedSections((prev) => [...prev, need]);
      return;
    }
    const nextDraft = { ...draft, doneSections: { ...draft.doneSections, [need]: true } };
    const next = nextSection(nextDraft, need);
    setDraft(next ? { ...nextDraft, activeSection: next } : nextDraft);
    if (!next) void finalizeOnboarding(nextDraft);
    else if (nextDraft.doneSections[next]) setAskedSections((prev) => [...prev, next]);
  }

  function restart() {
    clearBridgeTimer();
    photos.reset();
    setSaveError(null);
    setAskedSections([]);
    setDraft(createInitialOnboardingDraft());
    loadSavedProfile();
    setScreen("name");
  }

  return {
    screen,
    draft,
    askedSections,
    isSaving,
    photos,
    saveError: saveError === null ? null : getSaveErrorText(saveError),
    keepForLogin: isLoginRequired(saveError) ? () => keepOnboarding({ screen, draft }) : null,
    dialog,
    goToScreen: setScreen,
    updateName: (name: string) => setDraft((prev) => ({ ...prev, name })),
    updateBreed: (breed: string) => setDraft((prev) => ({ ...prev, breed })),
    submitName,
    skipBridgeNow,
    confirmPhotoAndContinue,
    selectSection: (need: OnboardingNeed) => setDraft((prev) => ({ ...prev, activeSection: need })),
    finishSection,
    pickSizeTier: (index: number) => setDraft((prev) => applySizeTier(prev, index)),
    changeWeight: (text: string) => setDraft((prev) => applyWeightText(prev, text)),
    toggleIngredient: (item: string) => setDraft((prev) => applyToggleIngredient(prev, item)),
    addCustomIngredient: (item: string) => setDraft((prev) => applyAddCustomIngredient(prev, item)),
    removeCustomIngredient: (item: string) => setDraft((prev) => applyRemoveCustomIngredient(prev, item)),
    setAllergyChoice: (choice: OnboardingAllergyChoice) => setDraft((prev) => applyAllergyChoice(prev, choice)),
    changeDiscomfortNote: (note: string) => setDraft((prev) => ({ ...prev, discomfortNote: note })),
    restart,
  };
}
