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

  async function join() {
    setIsAsked(true);
    setFailure(null);
    if (missing || photos.isLoading || isSaving || photos.isFrontChecking) return;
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
    photoError: photos.errors.front,
    /** 막지 않고 알리기만 한다. 이 화면은 편지를 시작하는 곳이라 3D가 덜 닮을 사진이어도 시작할 수 있다 */
    photoTip: photos.advice.front?.isBlocking ? `${photos.advice.front.softText} 그대로 써도 돼요.` : undefined,
    pickPhoto: (file: File) => void photos.pick("front", file),
    isSaving,
    message: failure ?? (isAsked ? missing : null),
    join,
  };
}
