import { useEffect, type Dispatch, type SetStateAction } from "react";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { fetchDogProfile, isLoginRequired } from "@/entities/pet/api";
import { imageUrlOf } from "@/entities/pet/images";
import { fillSavedProfile } from "../onboardingDraft";
import { changePhoto, weightOf } from "../onboardingModel";
import type { OnboardingDraft } from "../types";

type SetDraft = Dispatch<SetStateAction<OnboardingDraft>>;

async function loadSavedProfile(setDraft: SetDraft) {
  try {
    const saved = await fetchDogProfile();
    setDraft((prev) => (prev.savedImages ? prev : fillSavedProfile(prev, saved)));
  } catch (error) {
    if (isLoginRequired(error)) return; // 로그인 전이면 저장된 프로필도 없다. 저장할 때 로그인을 안내한다.
    // 칸은 비워 둔다. 저장할 때 다시 읽으므로 저장된 사진과 원료가 말없이 지워지지는 않는다.
    console.error("저장된 프로필을 불러오지 못했어요.", error);
  }
}

/** 온보딩의 사진 칸. 열 때 저장된 프로필로 빈칸을 채운다. */
export function useOnboardingPhotos(
  draft: OnboardingDraft,
  setDraft: SetDraft,
  { isSaving, onChange }: { isSaving: boolean; onChange: () => void },
) {
  const photos = usePetPhotos(draft.images, isSaving, (angle, imageUrl) => {
    onChange();
    setDraft((prev) => {
      const next = changePhoto(prev, angle, imageUrl);
      const hasFront = imageUrlOf(next.images, "front") !== null;
      return { ...next, photoConfirmed: hasFront && prev.photoConfirmed };
    });
  }, weightOf(draft), true);

  useEffect(() => {
    void loadSavedProfile(setDraft);
  }, [setDraft]);

  return { photos, loadSavedProfile: () => void loadSavedProfile(setDraft) };
}
