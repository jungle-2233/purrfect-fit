"use client";

import { PetPhotoSlots } from "@/components/pet-photos/PetPhotoSlots";
import type { PetPhotos } from "@/components/pet-photos/usePetPhotos";

interface PhotoSectionProps {
  photos: PetPhotos;
  isLast: boolean;
  onSkip: () => void;
  onNext: () => void;
}

export function PhotoSectionBody({
  photos,
  isLast,
  onSkip,
  onNext,
}: PhotoSectionProps) {
  return (
    <div>
      <p className="mb-3.5 text-[13.5px] text-foreground-muted">
        정면 전신 사진을 올리면 3D 모습으로 옷이 어울리는지 미리 볼 수 있어요. 사진만 올리고 마쳐도 돼요.
      </p>

      <PetPhotoSlots photos={photos} tone="onboarding" />

      <div className="mt-[18px] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSkip}
          disabled={photos.isLocked}
          className="cursor-pointer text-[13px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 hover:text-foreground disabled:opacity-60"
        >
          나중에 올릴게요
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={photos.isLoading}
          className="h-[38px] cursor-pointer rounded-full bg-foreground px-[18px] text-[13px] font-bold text-white transition hover:bg-brand disabled:opacity-60"
        >
          {isLast ? "완료하기" : "다음 항목 ›"}
        </button>
      </div>
    </div>
  );
}
