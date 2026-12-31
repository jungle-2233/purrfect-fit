import Image from "next/image";
import { useRef } from "react";
import type { PetImageAngle } from "@/entities/pet/types";
import { PHOTO_TYPES } from "@/lib/photo";

export type PetPhotoTone = "onboarding" | "profile";

const TONES: Record<PetPhotoTone, { empty: string; filled: string; error: string; button: string; muted: string; shape: string }> = {
  onboarding: {
    empty: "rounded-[14px] border-dashed border-[#d4c8be] bg-surface hover:border-brand hover:bg-personalized",
    filled: "rounded-[14px] border-brand bg-white",
    error: "rounded-[14px] border-dashed border-danger bg-surface",
    button: "rounded-full border-surface-border text-foreground hover:border-brand",
    muted: "text-foreground-muted",
    shape: "aspect-square",
  },
  profile: {
    empty: "rounded-xl border-dashed border-(--line) bg-(--field) hover:border-(--brand)",
    filled: "rounded-xl border-(--line) bg-white",
    error: "rounded-xl border-dashed border-(--danger) bg-(--field)",
    button: "rounded-[10px] border-(--line) hover:border-(--brand)",
    muted: "text-(--sub)",
    shape: "aspect-square @[720px]:aspect-[4/3]", // 한 줄로 넓게 놓이면 낮춘다
  },
};

/** 프로필 저장이 정면 사진 때문에 멈추면 이 칸으로 간다. */
export const FRONT_PHOTO_ID = "photo-front";

interface PetPhotoSlotProps {
  angle: PetImageAngle;
  label: string;
  tone: PetPhotoTone;
  imageUrl: string | null;
  isLoading: boolean;
  isChecking: boolean;
  isLocked: boolean;
  hasError: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}

export function PetPhotoSlot({ angle, label, tone, imageUrl, isLoading, isChecking, isLocked, hasError, onPick, onRemove }: PetPhotoSlotProps) {
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  const style = TONES[tone];
  const isFront = angle === "front";
  const choose = () => input.current?.click();
  const smallButton = `h-9 flex-1 cursor-pointer whitespace-nowrap border bg-white text-[12px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${style.button}`;

  return (
    <li className="flex min-w-0 flex-col">
      <input
        ref={input}
        type="file"
        disabled={isLocked}
        accept={PHOTO_TYPES.join(",")}
        aria-label={`${label} 사진 고르기`}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = ""; // 같은 사진을 다시 골라도 동작하게 한다.
        }}
      />
      <button
        ref={box}
        id={isFront ? FRONT_PHOTO_ID : undefined}
        type="button"
        disabled={isLocked}
        onClick={choose}
        aria-label={`${label} 사진 ${imageUrl ? "바꾸기" : "올리기"}`}
        aria-busy={isLoading || isChecking}
        className={`relative flex w-full cursor-pointer items-center justify-center overflow-hidden border-[1.5px] transition disabled:cursor-not-allowed disabled:opacity-60 ${style.shape} ${
          hasError ? style.error : imageUrl ? style.filled : style.empty
        }`}
      >
        {imageUrl ? (
          <Image src={imageUrl} alt={`${label} 사진 미리보기`} fill unoptimized className="object-cover" />
        ) : (
          <span aria-hidden className="text-[22px] leading-none">
            +
          </span>
        )}
        {isLoading && (
          <span role="status" className="absolute inset-0 flex items-center justify-center bg-white/80 text-[12px] font-bold">
            줄이는 중
          </span>
        )}
        {isChecking && (
          <span role="status" className="absolute inset-x-0 bottom-0 bg-white/85 py-1 text-[11.5px] font-bold">
            확인하는 중
          </span>
        )}
      </button>
      <p className="mt-1.5 text-center text-[13px] font-bold">
        {label} <span className={`text-[11.5px] font-normal ${style.muted}`}>{isFront ? "필수" : "선택"}</span>
      </p>
      {imageUrl && (
        <div className="mt-1.5 flex gap-1">
          <button type="button" disabled={isLocked} onClick={choose} aria-label={`${label} 사진 바꾸기`} className={smallButton}>
            바꾸기
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              onRemove();
              box.current?.focus(); // 누른 단추가 사라지므로 칸으로 돌아간다.
            }}
            aria-label={`${label} 사진 지우기`}
            className={smallButton}
          >
            지우기
          </button>
        </div>
      )}
    </li>
  );
}
