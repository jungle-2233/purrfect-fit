"use client";

import { useEffect, useRef, useState } from "react";
import { fetchDogProfile, isStorageFull, saveDogProfile } from "@/entities/pet/api";
import { imagesOf, isFrontMissing } from "@/entities/pet/images";
import { prepareModel, syncPetModel } from "@/entities/pet/petModel";
import type { PawAuraTone } from "../components/PawGradientMark";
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
  return isStorageFull(error)
    ? "저장 공간이 모자라요. 사진을 줄이거나 빼고 다시 저장해 주세요."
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

export function useOnboardingFlow() {
  const [screen, setScreen] = useState<OnboardingScreen>("name");
  const [draft, setDraft] = useState<OnboardingDraft>(createInitialOnboardingDraft);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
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
    prepareModel(draft.images); // 기다리지 않는다. 같은 사진으로 저장하면 이 결과를 쓴다.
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
      const profile = buildDogProfileFromDraft(targetDraft, await fetchDogProfile());
      await saveDogProfile(profile);
      void syncPetModel(imagesOf(profile));
      setScreen("done");
    } catch (error) {
      setSaveError(getSaveErrorText(error));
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
    saveError,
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
