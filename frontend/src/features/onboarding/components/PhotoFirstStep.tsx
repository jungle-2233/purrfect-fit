"use client";

import Image from "next/image";
import { PetPhotoSlots } from "@/components/pet-photos/PetPhotoSlots";
import type { PetPhotos } from "@/components/pet-photos/usePetPhotos";
import { imageUrlOf } from "@/entities/pet/images";

interface PhotoFirstStepProps {
  petName: string;
  photos: PetPhotos;
  onBackToName: () => void;
  onConfirmPhoto: () => void;
  onSkipPhoto: () => void;
}

export function PhotoFirstStep({ petName, photos, onBackToName, onConfirmPhoto, onSkipPhoto }: PhotoFirstStepProps) {
  const hasFront = imageUrlOf(photos.images, "front") !== null;

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={onBackToName}
        className="mb-3 cursor-pointer text-[13px] font-semibold text-foreground-muted/70 transition hover:text-foreground"
      >
        ‹ 이름 수정
      </button>
      <h1 className="text-[25px] font-black leading-[1.3] tracking-[-0.035em] text-foreground sm:text-[29px]">
        {hasFront ? "얼굴과 몸이 잘 보이나요?" : `${petName} 사진도 올려줄래요?`}
      </h1>
      <p className="mt-2 text-[14.5px] leading-[1.5] text-foreground-muted">
        {hasFront
          ? "괜찮으면 이 사진으로 3D 모습 만들기를 먼저 시작할게요."
          : "다음 정보를 고르는 동안 3D 모습을 미리 만들고 있을게요."}
      </p>

      <div className="mx-auto mt-6 max-w-[560px] rounded-[18px] border-[1.5px] border-surface-border bg-white/90 p-4 sm:p-5">
        <PetPhotoSlots photos={photos} tone="onboarding" />
      </div>

      {!hasFront && (
        <div className="mx-auto mt-3.5 grid max-w-[560px] grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="사진 참고 안내">
          <div className="flex items-center gap-3 rounded-[12px] border border-[#cfe0d6] bg-[#f8fbf9] px-3.5 py-3 text-left">
            <span className="relative size-[60px] shrink-0 overflow-hidden rounded-[10px] border border-[#cfe0d6]">
              <Image src="/onboarding/guide-good.png" alt="정면 전신 예시" fill className="object-cover" />
            </span>
            <div>
              <div className="text-[12px] font-extrabold text-safe">잘 나와요</div>
              <div className="mt-0.5 text-[12px] leading-[1.35] text-foreground-muted">
                정면에서 얼굴과
                <br />
                몸이 다 보이는 사진
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-[12px] border border-surface-border bg-surface px-3.5 py-3 text-left">
            <span className="relative size-[60px] shrink-0 overflow-hidden rounded-[10px] border border-surface-border">
              <Image src="/onboarding/guide-bad.png" alt="일부 잘린 예시" fill className="object-cover" />
            </span>
            <div>
              <div className="text-[12px] font-extrabold text-foreground-muted">덜 닮을 수 있어요</div>
              <div className="mt-0.5 text-[12px] leading-[1.35] text-foreground-muted">
                너무 가깝거나
                <br />
                일부가 잘린 사진
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5">
        {photos.images.length > 0 || photos.isLoading ? (
          <button
            type="button"
            onClick={onConfirmPhoto}
            disabled={photos.isLoading}
            className="h-[46px] cursor-pointer rounded-full bg-brand px-6 text-[14px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
          >
            이 사진으로 할게요
          </button>
        ) : (
          <button
            type="button"
            onClick={onSkipPhoto}
            className="cursor-pointer text-[13.5px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 transition hover:text-foreground hover:decoration-foreground"
          >
            지금 사진이 없어요
          </button>
        )}
      </div>
    </div>
  );
}
