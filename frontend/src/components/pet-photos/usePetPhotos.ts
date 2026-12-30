import { useEffect, useRef, useState } from "react";
import { addWeightEarly, makeCustomDogEarly, readPhotoEarly } from "@/entities/pet/customDog";
import { imageUrlOf, isFrontMissing } from "@/entities/pet/images";
import type { PetImage, PetImageAngle } from "@/entities/pet/types";
import { checkPhoto, shrinkPhoto } from "@/lib/photo";

type ByAngle<T> = Partial<Record<PetImageAngle, T>>;

export type PetPhotos = ReturnType<typeof usePetPhotos>;

/**
 * 방향별 사진을 고르고 지운다. 사진 목록은 부르는 쪽이 갖고, 바뀔 때 onChange로 알린다(지우면 null).
 * isLocked면 사진을 바꿀 수 없다. 저장하는 동안 쓴다.
 * 바뀔 때마다 그 사진들로 3D를 미리 만들게 한다. weightKg는 아는 몸무게다. 모르면 null이고, 적는 대로 더한다.
 * isFrontRequired면 사진이 한 장도 없을 때도 정면을 넣으라고 알린다.
 */
export function usePetPhotos(
  images: PetImage[],
  isLocked: boolean,
  onChange: (angle: PetImageAngle, imageUrl: string | null) => void,
  weightKg: number | null = null,
  isFrontRequired = false,
) {
  const [errors, setErrors] = useState<ByAngle<string>>({});
  const [loading, setLoading] = useState<ByAngle<boolean>>({});
  const [isFrontAsked, setIsFrontAsked] = useState(false);
  // 줄이는 동안 다른 사진을 고르거나 지우면 먼저 고른 사진은 버린다.
  const latest = useRef<ByAngle<symbol>>({});
  const isPicked = useRef(false);

  useEffect(() => {
    if (!isPicked.current) return addWeightEarly(images, weightKg); // 저장된 사진을 채운 것은 이미 만들어 두었다
    isPicked.current = false;
    makeCustomDogEarly(images, weightKg);
  }, [images, weightKg]);

  function begin(angle: PetImageAngle, isLoading: boolean) {
    const turn = Symbol();
    latest.current[angle] = turn;
    setErrors((current) => ({ ...current, [angle]: undefined }));
    setLoading((current) => ({ ...current, [angle]: isLoading }));
    return turn;
  }

  async function pick(angle: PetImageAngle, file: File) {
    if (isLocked) return;
    const problem = checkPhoto(file);
    if (problem) {
      setErrors((current) => ({ ...current, [angle]: problem }));
      return;
    }
    const turn = begin(angle, true);
    const imageUrl = await shrinkPhoto(file).catch((error: unknown) => {
      console.error("사진을 줄이지 못했어요.", error);
      return null;
    });
    if (latest.current[angle] !== turn) return;
    setLoading((current) => ({ ...current, [angle]: false }));
    if (imageUrl) {
      isPicked.current = true;
      readPhotoEarly({ angle, imageUrl });
      onChange(angle, imageUrl);
    } else setErrors((current) => ({ ...current, [angle]: "사진을 읽지 못했어요. 다른 사진을 골라 주세요." }));
  }

  const needsFront = isFrontRequired ? imageUrlOf(images, "front") === null : isFrontMissing(images);

  return {
    images,
    isLocked,
    errors: { ...errors, front: errors.front ?? (isFrontAsked && needsFront ? "꼭 필요한 사진이에요. 넣어 주세요." : undefined) },
    loading,
    isLoading: Object.values(loading).some(Boolean),
    pick,
    remove(angle: PetImageAngle) {
      if (isLocked) return;
      begin(angle, false);
      isPicked.current = true;
      onChange(angle, null);
    },
    /** 필요한 정면이 없으면 알리고 false를 돌려준다. */
    checkFront(): boolean {
      setIsFrontAsked(true);
      if (needsFront) setErrors((current) => ({ ...current, front: undefined })); // 앞선 오류가 이 안내를 가리지 않게 한다.
      return !needsFront;
    },
    /** 오류 안내와 줄이는 중인 사진을 버린다. 사진 목록은 그대로 둔다. */
    reset() {
      latest.current = {};
      setErrors({});
      setLoading({});
      setIsFrontAsked(false);
    },
  };
}
