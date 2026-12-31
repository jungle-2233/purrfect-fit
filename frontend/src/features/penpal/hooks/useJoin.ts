import { useMemo, useState } from "react";
import { usePetPhotos } from "@/components/pet-photos/usePetPhotos";
import { saveDogProfile } from "@/entities/pet/api";
import { startCustomDog } from "@/entities/pet/customDog";
import { imagesOf, imageUrlOf, setImage } from "@/entities/pet/images";
import { syncPetModel } from "@/entities/pet/petModel";
import type { DogProfile } from "@/entities/pet/types";
import { failureText, joinPenpal } from "../api";
import type { PenpalState } from "../types";

/** 나이 확인과 사진을 받아 참여를 켠다. 새로 고른 사진은 강아지 프로필에 먼저 저장한다. */
export function useJoin(dog: DogProfile, onJoined: (penpal: PenpalState) => void) {
  const [isAdult, setIsAdult] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isAsked, setIsAsked] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const images = useMemo(() => (picked ? setImage(imagesOf(dog), "front", picked) : imagesOf(dog)), [dog, picked]);
  const photos = usePetPhotos(images, isSaving, (_angle, imageUrl) => setPicked(imageUrl), dog.weightKg);
  const photoUrl = imageUrlOf(images, "front");

  const missing = !photoUrl ? `${dog.name} 사진을 넣어 주세요.` : !isAdult ? "만 19세 이상인지 확인해 주세요." : null;

  const advice = photos.advice.front;
  // 강아지가 없는 사진만 막는다. 이 화면에는 "그래도 쓸게요" 버튼이 없어서, 나머지는 알리고 그대로 시작할 수 있게 둔다
  const isPhotoBad = photos.isFrontChecking || Boolean(advice?.isBlocking && !advice.canUse);

  async function join() {
    setIsAsked(true);
    setFailure(null);
    if (missing || photos.isLoading || isSaving || isPhotoBad) return;
    setIsSaving(true);
    try {
      if (picked) {
        const saved = await saveDogProfile({ ...dog, images }, dog);
        void syncPetModel(saved.petId, imagesOf(saved));
        void startCustomDog(saved);
        setPicked(null); // 참여에 실패해 다시 눌러도 같은 사진을 또 올리지 않는다
      }
      onJoined(await joinPenpal(true));
    } catch (error) {
      console.error("개개팅을 시작하지 못했어요.", error);
      setFailure(failureText(error, "시작하지 못했어요. 한 번 더 눌러 주세요."));
      setIsSaving(false);
    }
  }

  return {
    isAdult,
    setIsAdult,
    photoUrl,
    hasNewPhoto: picked !== null,
    isPhotoLoading: photos.isLoading || photos.isFrontChecking,
    photoError: photos.errors.front ?? (advice?.isBlocking ? advice.text : undefined),
    pickPhoto: (file: File) => void photos.pick("front", file),
    isSaving,
    message: failure ?? (isAsked ? missing : null),
    join,
  };
}
