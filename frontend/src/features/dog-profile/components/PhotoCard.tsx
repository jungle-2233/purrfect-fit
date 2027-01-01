"use client";

import { useMemo } from "react";
import { Card } from "@/components/Card";
import { PetPhotoSlots } from "@/components/pet-photos/PetPhotoSlots";
import type { PetPhotos } from "@/components/pet-photos/usePetPhotos";
import { photoKeyOf, type PetModel } from "@/entities/pet/petModel";
import { failureText } from "@/entities/pet/petModelText";
import { usePetModel } from "@/entities/pet/usePetModel";

/** isMaking, isMade: 사진으로 만드는 내 강아지만의 3D. 비슷한 강아지(model)를 못 골라도 이것은 만들어진다. */
function guideOf(photoKey: string | null, model: PetModel | null, isMaking: boolean, isMade: boolean): string {
  if (photoKey === null) return "메인에서 만날 모습을 만들 때 이 사진을 써요.";
  if (model?.photoKey !== photoKey) return "저장하면 이 사진으로 메인에서 만날 모습을 만들어요.";
  if (isMaking || (model.status === "processing" && !isMade)) return "메인에서 만날 모습을 만들고 있어요.";
  if (model.status === "failed" && !isMade) return `${failureText(model.failureReason)} 사진을 바꾸거나 메인에서 다시 시도해 주세요.`;
  return "메인에서 만날 모습이 만들어졌어요.";
}

/** "2027-01-08T07:24:00Z" → "1월 8일 16:24" */
function toKoreanTime(time: string): string {
  return new Date(time).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
}

/** lockedUntil: 이때까지 사진을 바꿀 수 없다. 3D가 만들어진 사진만 그렇다. */
export function PhotoCard({ photos, lockedUntil = null }: { photos: PetPhotos; lockedUntil?: string | null }) {
  const { model, isMakingCustom, customUrl } = usePetModel();
  const { images } = photos;
  const photoKey = useMemo(() => (images.length > 0 ? photoKeyOf(images) : null), [images]);

  return (
    <Card title="사진">
      <p className="-mt-2 mb-3 text-[13px] text-(--sub)">{guideOf(photoKey, model, isMakingCustom, customUrl !== null)}</p>
      {lockedUntil && (
        <p className="mb-3 rounded-xl bg-(--field) px-3 py-2 text-[13px] font-bold">
          사진은 일주일에 한 번만 바꿀 수 있어요. {toKoreanTime(lockedUntil)}부터 다시 바꿀 수 있어요.
        </p>
      )}
      <PetPhotoSlots photos={photos} tone="profile" />
    </Card>
  );
}
