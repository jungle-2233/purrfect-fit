import Image from "next/image";
import { useRef } from "react";
import { PHOTO_TYPES } from "@/lib/photo";
import { dogFacts } from "../text";
import type { PenpalDog } from "../types";

interface ProfilePreviewProps {
  dog: PenpalDog;
  isLoading: boolean;
  isLocked: boolean;
  error?: string;
  tip?: string;
  onPick: (file: File) => void;
}

/** 상대에게 보이는 내 정보. 꼭 필요한 사진 한 장을 여기서 넣거나 바꾼다. */
export function ProfilePreview({ dog, isLoading, isLocked, error, tip, onPick }: ProfilePreviewProps) {
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const isDisabled = isLocked || isLoading;
  return (
    <div className="flex items-center gap-3.5 rounded-[22px] bg-white/55 p-4">
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES.join(",")}
        aria-label={`${dog.name} 사진 고르기`}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = ""; // 같은 사진을 다시 골라도 동작하게 한다
        }}
      />
      {dog.imageUrl ? (
        <div className="relative h-[104px] w-[84px] shrink-0 overflow-hidden rounded-[18px] border-4 border-white bg-brand-soft">
          <Image src={dog.imageUrl} alt={`${dog.name} 사진`} fill unoptimized className="object-cover" />
        </div>
      ) : (
        <button
          type="button"
          disabled={isDisabled}
          onClick={choose}
          className="flex h-[104px] w-[84px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-[18px] border-2 border-dashed border-[#8a6a5c] bg-surface text-[13px] font-bold text-brand transition hover:bg-white disabled:opacity-60"
        >
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
          {isLoading ? "준비 중" : "사진 넣기"}
        </button>
      )}
      <div className="min-w-0">
        <p className="truncate text-[16px] font-bold">{dog.name} 보호자</p>
        <p className="mt-0.5 text-[13px] text-foreground-muted">{dogFacts(dog)}</p>
        {dog.imageUrl ? (
          <button
            type="button"
            disabled={isDisabled}
            onClick={choose}
            className="mt-1 min-h-11 rounded-full bg-brand-soft px-4 text-[13px] font-bold text-brand transition hover:brightness-95 disabled:opacity-60"
          >
            {isLoading ? "준비 중" : "사진 바꾸기"}
          </button>
        ) : (
          <p className="mt-2 text-[13px] font-semibold leading-[1.5] text-brand">{dog.name} 사진 한 장이 꼭 필요해요.</p>
        )}
        {error && <p role="alert" className="mt-1 text-[13px] font-bold text-danger">{error}</p>}
        <p role="status" className="mt-1 text-[13px] leading-[1.5] text-foreground-muted empty:hidden">{tip}</p>
      </div>
    </div>
  );
}
