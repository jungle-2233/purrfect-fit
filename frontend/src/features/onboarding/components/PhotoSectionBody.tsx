"use client";

import Image from "next/image";

interface PhotoSectionProps {
  photoUrl: string | null;
  photoError: string | null;
  isLast: boolean;
  onSelectPhoto: (file: File) => void;
  onSkip: () => void;
  onNext: () => void;
}

export function PhotoSectionBody({
  photoUrl,
  photoError,
  isLast,
  onSelectPhoto,
  onSkip,
  onNext,
}: PhotoSectionProps) {
  return (
    <div>
      <p className="mb-3.5 text-[13.5px] text-foreground-muted">
        정면·전신 사진 1장을 올리면 3D 모습으로 옷이 어울리는지 미리 볼 수 있어요.
      </p>

      <label
        className={`flex cursor-pointer items-center gap-4 rounded-[12px] border-[1.5px] p-4 transition ${
          photoUrl
            ? "border-brand bg-personalized"
            : "border-dashed border-[#d4c8be] bg-surface hover:border-brand hover:bg-personalized"
        }`}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onSelectPhoto(file);
            event.target.value = "";
          }}
        />
        <span className="relative flex size-[68px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-surface-muted text-[22px] text-brand">
          {photoUrl ? (
            <Image
              src={photoUrl}
              alt="올린 강아지 사진 미리보기"
              fill
              unoptimized
              className="object-cover"
            />
          ) : (
            "+"
          )}
        </span>
        <div>
          <div className="text-[14.5px] font-extrabold text-foreground">
            {photoUrl ? "사진 등록됨 · 3D 모습 준비 예정" : "눌러서 사진 올리기"}
          </div>
          <div className="mt-0.5 text-[12.5px] text-foreground-muted">
            {photoUrl
              ? "다른 사진으로 바꾸려면 다시 눌러주세요."
              : "JPG, PNG, WEBP · 2MB 이하 (사진만 올리고 마쳐도 돼요)"}
          </div>
        </div>
      </label>

      {photoError && (
        <p role="alert" className="mt-2 text-[12.5px] font-semibold text-danger">
          {photoError}
        </p>
      )}

      <div className="mt-[18px] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSkip}
          className="cursor-pointer text-[13px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 hover:text-foreground"
        >
          나중에 올릴게요
        </button>
        <button
          type="button"
          onClick={onNext}
          className="h-[38px] cursor-pointer rounded-full bg-foreground px-[18px] text-[13px] font-bold text-white transition hover:bg-brand"
        >
          {isLast ? "완료하기" : "다음 항목 ›"}
        </button>
      </div>
    </div>
  );
}
