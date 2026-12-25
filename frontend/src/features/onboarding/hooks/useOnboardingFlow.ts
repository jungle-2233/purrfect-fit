"use client";

import { useEffect, useRef, useState } from "react";
import { fetchDogProfile, saveDogProfile } from "@/entities/pet/api";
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
  sortNeedsByFlow,
} from "../onboardingModel";
import { readOnboardingPhotoAsDataUrl, validateOnboardingPhoto } from "../photo";
import type { OnboardingAllergyChoice, OnboardingDraft, OnboardingNeed, OnboardingScreen } from "../types";

function resolveAuraTone(draft: OnboardingDraft): PawAuraTone {
  const hasAllergy = draft.needs.includes("allergy");
  const hasSize = draft.needs.includes("size");
  const hasPhoto = draft.needs.includes("photo");

  if (draft.activeSection === "allergy" || (hasAllergy && !hasSize && !hasPhoto)) return "allergy";
  if (draft.activeSection === "photo" || (hasPhoto && !hasAllergy && !hasSize)) return "photo";
  return draft.needs.length >= 2 ? "mixed" : "default";
}

export function useOnboardingFlow() {
  const [screen, setScreen] = useState<OnboardingScreen>("name");
  const [draft, setDraft] = useState<OnboardingDraft>(createInitialOnboardingDraft);
  const [isSaving, setIsSaving] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const bridgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    // shortcut: 3D 생성 API가 연결되면 이 시점에 백그라운드 생성 요청을 호출한다.
    setDraft((prev) => ({
      ...prev,
      photoConfirmed: Boolean(prev.photoUrl),
      needs: prev.needs.filter((item) => item !== "photo"),
    }));
    startBridgeToNeeds();
  }

  function skipPhotoFirst() {
    setPhotoError(null);
    setDraft((prev) => ({ ...prev, photoUrl: null, photoConfirmed: false }));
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
    setSaveError(null);
    setIsSaving(true);

    try {
      const existing = await fetchDogProfile();
      await saveDogProfile(buildDogProfileFromDraft(targetDraft, existing));
      setScreen("done");
    } catch {
      setSaveError("프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsSaving(false);
    }
  }

  function finishSection(need: OnboardingNeed) {
    const nextDraft: OnboardingDraft = {
      ...draft,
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

  async function selectPhoto(file: File) {
    const error = validateOnboardingPhoto(file);
    if (error) {
      setPhotoError(error);
      return;
    }

    setPhotoError(null);
    try {
      const photoUrl = await readOnboardingPhotoAsDataUrl(file);
      setDraft((prev) => ({
        ...prev,
        photoUrl,
        photoConfirmed: screen === "stack" ? true : prev.photoConfirmed,
      }));
    } catch {
      setPhotoError("사진을 불러오지 못했어요. 다른 사진으로 시도해 주세요.");
    }
  }

  function restart() {
    clearBridgeTimer();
    setPhotoError(null);
    setSaveError(null);
    setDraft(createInitialOnboardingDraft());
    setScreen("name");
  }

  return {
    screen,
    draft,
    auraTone: resolveAuraTone(draft),
    isSaving,
    photoError,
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
    finishSection,
    finishAll: () => void finalizeOnboarding(draft),
    pickSizeTier: (index: number) => setDraft((prev) => applySizeTier(prev, index)),
    changeExactKg: (kg: number) => setDraft((prev) => applyExactKg(prev, kg)),
    clearSize: () => setDraft((prev) => ({ ...prev, sizeTierIdx: null, exactKg: null })),
    toggleIngredient: (item: string) => setDraft((prev) => applyToggleIngredient(prev, item)),
    addCustomIngredient: (item: string) => setDraft((prev) => applyAddCustomIngredient(prev, item)),
    removeCustomIngredient: (item: string) => setDraft((prev) => applyRemoveCustomIngredient(prev, item)),
    setAllergyChoice: (choice: OnboardingAllergyChoice) => setDraft((prev) => applyAllergyChoice(prev, choice)),
    changeDiscomfortNote: (note: string) => setDraft((prev) => ({ ...prev, discomfortNote: note })),
    selectPhoto,
    clearPhoto: () => {
      setPhotoError(null);
      setDraft((prev) => ({ ...prev, photoUrl: null, photoConfirmed: false }));
    },
    restart,
  };
}
