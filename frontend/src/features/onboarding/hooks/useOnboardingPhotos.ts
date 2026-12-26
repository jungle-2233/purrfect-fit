import { useEffect, type Dispatch, type SetStateAction } from "react";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { fetchDogProfile, isLoginRequired } from "@/entities/pet/api";
import { imagesOf, imageUrlOf } from "@/entities/pet/images";
import { changePhoto, fillSavedPhotos } from "../onboardingModel";
import type { OnboardingDraft } from "../types";

type SetDraft = Dispatch<SetStateAction<OnboardingDraft>>;

async function loadSavedPhotos(setDraft: SetDraft) {
  try {
    const saved = await fetchDogProfile();
    setDraft((prev) => (prev.savedImages ? prev : fillSavedPhotos(prev, saved ? imagesOf(saved) : [])));
  } catch (error) {
    if (isLoginRequired(error)) return; // 로그인 전이면 저장된 사진도 없다. 저장할 때 로그인을 안내한다.
    // 칸은 비워 둔다. 저장할 때 다시 읽으므로 저장된 사진이 지워지지는 않는다.
    console.error("저장된 사진을 불러오지 못했어요.", error);
  }
}

/** 온보딩의 사진 칸. 열 때 저장된 사진을 채운다. isInStack이면 정면을 넣는 것으로 사진 확인을 마친다. */
export function useOnboardingPhotos(
  draft: OnboardingDraft,
  setDraft: SetDraft,
  { isInStack, isSaving, onChange }: { isInStack: boolean; isSaving: boolean; onChange: () => void },
) {
  const photos = usePetPhotos(draft.images, isSaving, (angle, imageUrl) => {
    onChange();
    setDraft((prev) => {
      const next = changePhoto(prev, angle, imageUrl);
      const hasFront = imageUrlOf(next.images, "front") !== null;
      return { ...next, photoConfirmed: hasFront && (isInStack || prev.photoConfirmed) };
    });
  });

  useEffect(() => {
    void loadSavedPhotos(setDraft);
  }, [setDraft]);

  return { photos, loadSavedPhotos: () => void loadSavedPhotos(setDraft) };
}
