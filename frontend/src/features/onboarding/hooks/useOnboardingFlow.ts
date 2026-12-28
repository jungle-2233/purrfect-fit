"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/useConfirm";
import { fetchConfirmed, isLoginRequired, PhotoSaveError, saveDogProfile } from "@/entities/pet/api";
import { eraseQuestion } from "@/entities/pet/changes";
import { prepareCustomDog, startCustomDog } from "@/entities/pet/customDog";
import { imagesOf, isFrontMissing } from "@/entities/pet/images";
import { prepareModel, syncPetModel } from "@/entities/pet/petModel";
import type { PawAuraTone } from "../components/PawGradientMark";
import { keepOnboarding, keptOnboarding } from "../keptOnboarding";
import {
  applyAddCustomIngredient,
  applyAllergyChoice,
  applyExactKg,
  applyRemoveCustomIngredient,
  applySizeTier,
  applyToggleIngredient,
} from "../onboardingDraft";
import {
  BRIDGE_DURATION_MS,
  buildDogProfileFromDraft,
  createInitialOnboardingDraft,
  keepFailedPhotos,
  skipPhotos,
  sortNeedsByFlow,
} from "../onboardingModel";
import type { OnboardingAllergyChoice, OnboardingDraft, OnboardingNeed, OnboardingScreen } from "../types";
import { useOnboardingPhotos } from "./useOnboardingPhotos";

function resolveAuraTone(draft: OnboardingDraft): PawAuraTone {
  const hasAllergy = draft.needs.includes("allergy");
  const hasSize = draft.needs.includes("size");
  const hasPhoto = draft.needs.includes("photo");

  if (draft.activeSection === "allergy" || (hasAllergy && !hasSize && !hasPhoto)) return "allergy";
  if (draft.activeSection === "photo" || (hasPhoto && !hasAllergy && !hasSize)) return "photo";
  return draft.needs.length >= 2 ? "mixed" : "default";
}

function getSaveErrorText(error: unknown): string {
  return error instanceof PhotoSaveError
    ? error.message
    : "프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

/** 정면 사진이 빠졌을 때 사진 항목을 다시 연다. */
function reopenPhotoSection(draft: OnboardingDraft): OnboardingDraft {
  return {
    ...draft,
    needs: sortNeedsByFlow([...draft.needs, "photo"]),
    activeSection: "photo",
    doneSections: { ...draft.doneSections, photo: false },
  };
}

/** 저장된 알레르기가 지워질 때 보호자가 취소하면 저장하지 않고 false를 돌려준다. */
async function saveDraft(draft: OnboardingDraft, confirm: ReturnType<typeof useConfirm>["confirm"]): Promise<boolean> {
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
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const { confirm, dialog } = useConfirm();
  const bridgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { photos, loadSavedPhotos } = useOnboardingPhotos(draft, setDraft, {
    isInStack: screen === "stack",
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

  function startBridgeToNeeds() {
    clearBridgeTimer();
    setScreen("bridge");
    bridgeTimerRef.current = setTimeout(() => {
      bridgeTimerRef.current = null;
      setScreen("needs");
    }, BRIDGE_DURATION_MS);
  }

  function submitName() {
    if (!draft.name.trim()) return;
    clearBridgeTimer();
    setScreen("photo-first");
  }

  function skipBridgeNow() {
    clearBridgeTimer();
    setScreen("needs");
  }

  function confirmPhotoAndContinue() {
    if (!photos.checkFront()) return;
    // 기다리지 않는다. 같은 사진으로 저장하면 이 결과를 쓴다. 저장된 사진 그대로면 새로 만들 것이 없다.
    if (draft.changedAngles.length > 0) {
      prepareModel(draft.images);
      prepareCustomDog(draft.images);
    }
    setDraft((prev) => ({
      ...prev,
      photoConfirmed: true,
      needs: prev.needs.filter((item) => item !== "photo"),
    }));
    startBridgeToNeeds();
  }

  /** 칸이 비어 있을 때만 나오는 단추다. 저장된 사진을 칸에서 지웠다면 지운 대로 둔다. */
  function skipPhotoFirst() {
    photos.reset();
    startBridgeToNeeds();
  }

  function toggleNeed(need: OnboardingNeed) {
    setDraft((prev) => {
      const exists = prev.needs.includes(need);
      return {
        ...prev,
        needs: exists ? prev.needs.filter((item) => item !== need) : [...prev.needs, need],
      };
    });
  }

  function enterStack() {
    if (draft.needs.length === 0) return;
    setDraft((prev) => {
      const ordered = sortNeedsByFlow(prev.needs);
      return { ...prev, needs: ordered, activeSection: ordered[0] };
    });
    setScreen("stack");
  }

  async function finalizeOnboarding(targetDraft: OnboardingDraft) {
    clearBridgeTimer();
    if (isFrontMissing(targetDraft.images)) {
      photos.checkFront();
      setDraft(reopenPhotoSection);
      setScreen("stack");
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

  function finishSection(need: OnboardingNeed, changes: Partial<OnboardingDraft> = {}) {
    const nextDraft: OnboardingDraft = {
      ...draft,
      ...changes,
      doneSections: { ...draft.doneSections, [need]: true },
    };
    const idx = nextDraft.needs.indexOf(need);
    const nextUndone =
      nextDraft.needs.slice(idx + 1).find((item) => !nextDraft.doneSections[item]) ??
      nextDraft.needs.find((item) => !nextDraft.doneSections[item]);

    if (nextUndone) {
      setDraft({ ...nextDraft, activeSection: nextUndone });
      return;
    }

    setDraft(nextDraft);
    void finalizeOnboarding(nextDraft);
  }

  function skipPhotoSection() {
    if (isSaving) return;
    photos.reset();
    finishSection("photo", skipPhotos(draft));
  }

  function restart() {
    clearBridgeTimer();
    photos.reset();
    setSaveError(null);
    setDraft(createInitialOnboardingDraft());
    loadSavedPhotos();
    setScreen("name");
  }

  return {
    screen,
    draft,
    auraTone: resolveAuraTone(draft),
    isSaving,
    photos,
    saveError: saveError === null ? null : getSaveErrorText(saveError),
    keepForLogin: isLoginRequired(saveError) ? () => keepOnboarding({ screen, draft }) : null,
    dialog,
    goToScreen: setScreen,
    updateName: (name: string) => setDraft((prev) => ({ ...prev, name })),
    submitName,
    skipBridgeNow,
    confirmPhotoAndContinue,
    skipPhotoFirst,
    toggleNeed,
    enterStack,
    selectSection: (need: OnboardingNeed) => setDraft((prev) => ({ ...prev, activeSection: need })),
    // 줄이는 중인 사진이 빠진 채로 저장되지 않게 기다린다.
    finishSection: (need: OnboardingNeed) => {
      if (!photos.isLoading) finishSection(need);
    },
    skipPhotoSection,
    finishAll: () => {
      if (!photos.isLoading) void finalizeOnboarding(draft);
    },
    pickSizeTier: (index: number) => setDraft((prev) => applySizeTier(prev, index)),
    changeExactKg: (kg: number) => setDraft((prev) => applyExactKg(prev, kg)),
    clearSize: () => setDraft((prev) => ({ ...prev, sizeTierIdx: null, exactKg: null })),
    toggleIngredient: (item: string) => setDraft((prev) => applyToggleIngredient(prev, item)),
    addCustomIngredient: (item: string) => setDraft((prev) => applyAddCustomIngredient(prev, item)),
    removeCustomIngredient: (item: string) => setDraft((prev) => applyRemoveCustomIngredient(prev, item)),
    setAllergyChoice: (choice: OnboardingAllergyChoice) => setDraft((prev) => applyAllergyChoice(prev, choice)),
    changeDiscomfortNote: (note: string) => setDraft((prev) => ({ ...prev, discomfortNote: note })),
    restart,
  };
}
