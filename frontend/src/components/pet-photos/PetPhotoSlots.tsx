"use client";

import { imageUrlOf, PET_IMAGE_ANGLES } from "@/entities/pet/images";
import { PHOTO_GUIDE } from "@/lib/photo";
import { PetPhotoSlot, type PetPhotoTone } from "./PetPhotoSlot";
import type { PetPhotos } from "./usePetPhotos";

/** 정면, 왼쪽, 오른쪽, 뒤, 배 사진을 한 장씩 받는 칸. tone은 놓이는 화면의 모양을 고른다. */
export function PetPhotoSlots({ photos, tone }: { photos: PetPhotos; tone: PetPhotoTone }) {
  const mutedText = tone === "profile" ? "text-(--sub)" : "text-foreground-muted";
  const errorText = tone === "profile" ? "text-(--danger)" : "text-danger";
  const keepButton = tone === "profile" ? "border-(--line)" : "border-surface-border text-foreground";

  return (
    <div className="@container text-left">
      <p className="text-[13.5px] font-bold">여러 방향을 넣을수록 더 닮아져요</p>
      <p className={`mt-1 text-[12.5px] leading-[1.5] ${mutedText}`}>
        왼쪽과 오른쪽은 강아지 기준이에요. {PHOTO_GUIDE}
      </p>
      <ul className="mt-3 grid grid-cols-3 gap-x-2 gap-y-4 @[480px]:grid-cols-5">
        {PET_IMAGE_ANGLES.map(({ angle, label }) => (
          <PetPhotoSlot
            key={angle}
            angle={angle}
            label={label}
            tone={tone}
            imageUrl={imageUrlOf(photos.images, angle)}
            isLoading={Boolean(photos.loading[angle])}
            isChecking={Boolean(photos.checking[angle])}
            isLocked={photos.isLocked}
            hasError={Boolean(photos.errors[angle] || photos.advice[angle]?.isBlocking)}
            onPick={(file) => photos.pick(angle, file)}
            onRemove={() => photos.remove(angle)}
          />
        ))}
      </ul>
      <div role="alert" className={`text-[12.5px] font-bold ${errorText}`}>
        {PET_IMAGE_ANGLES.map(
          ({ angle, label }) =>
            photos.errors[angle] && (
              <p key={angle} className="mt-2">
                {label}: {photos.errors[angle]}
              </p>
            ),
        )}
        {PET_IMAGE_ANGLES.map(({ angle, label }) => {
          const advice = photos.advice[angle];
          return advice?.isBlocking && (
            <p key={angle} className="mt-2">
              {label}: {advice.text}
              {advice.canUse && (
                <button
                  type="button"
                  disabled={photos.isLocked}
                  onClick={photos.keepFront}
                  className={`ml-2 inline-flex min-h-8 cursor-pointer items-center rounded-full border bg-white px-3 text-[12px] font-bold disabled:opacity-60 ${keepButton}`}
                >
                  그래도 쓸게요
                </button>
              )}
            </p>
          );
        })}
      </div>
      <div role="status" className={`text-[12.5px] leading-[1.5] ${mutedText}`}>
        {PET_IMAGE_ANGLES.map(({ angle, label }) => {
          const advice = photos.advice[angle];
          return advice && !advice.isBlocking && (
            <p key={angle} className="mt-2">
              <b className="font-bold">{label}</b>: {advice.text}
            </p>
          );
        })}
      </div>
    </div>
  );
}
