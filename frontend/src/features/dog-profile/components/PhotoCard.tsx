"use client";

import { useMemo } from "react";
import { Card } from "@/components/Card";
import { PetPhotoSlots } from "@/components/pet-photos/PetPhotoSlots";
import type { PetPhotos } from "@/components/pet-photos/usePetPhotos";
import { photoKeyOf, type PetModel } from "@/entities/pet/petModel";
import { failureText, needsNewPhoto } from "@/entities/pet/petModelText";
import { usePetModel } from "@/entities/pet/usePetModel";

/** made: 사진으로 만드는 내 강아지만의 3D */
function guideOf(photoKey: string | null, model: PetModel | null, made: { url: string | null; failure: string | null }): string {
  if (photoKey === null) return "메인에서 만날 모습을 만들 때 이 사진을 써요.";
  if (model?.photoKey !== photoKey) return "저장하면 이 사진으로 메인에서 만날 모습을 만들어요.";
  if (made.url !== null) return "메인에서 만날 모습이 만들어졌어요.";
  if (made.failure === null) return "메인에서 만날 모습을 만들고 있어요.";
  return `${failureText(made.failure)} ${needsNewPhoto(made.failure) ? "다른 사진으로 바꿔 주세요." : "메인에서 다시 시도해 주세요."}`;
}

export function PhotoCard({ photos }: { photos: PetPhotos }) {
  const { model, customUrl, failure } = usePetModel();
  const { images } = photos;
  const photoKey = useMemo(() => (images.length > 0 ? photoKeyOf(images) : null), [images]);

  return (
    <Card title="사진">
      <p className="-mt-2 mb-3 text-[13px] text-(--sub)">{guideOf(photoKey, model, { url: customUrl, failure })}</p>
      <PetPhotoSlots photos={photos} tone="profile" />
    </Card>
  );
}
