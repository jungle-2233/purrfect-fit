"use client";

import Image from "next/image";

interface PhotoFirstStepProps {
  petName: string;
  photoUrl: string | null;
  photoError: string | null;
  onBackToName: () => void;
  onSelectPhoto: (file: File) => void;
  onClearPhoto: () => void;
  onConfirmPhoto: () => void;
  onSkipPhoto: () => void;
}

export function PhotoFirstStep({
  petName,
  photoUrl,
  photoError,
  onBackToName,
  onSelectPhoto,
  onClearPhoto,
  onConfirmPhoto,
  onSkipPhoto,
}: PhotoFirstStepProps) {
  if (photoUrl) {
    return (
      <div className="text-center">
        <h1 className="text-[25px] font-black leading-[1.3] tracking-[-0.035em] text-foreground sm:text-[29px]">
          얼굴과 몸이 잘 보이나요?
        </h1>
        <p className="mt-2 text-[14.5px] leading-[1.5] text-foreground-muted">
          괜찮으면 이 사진으로 3D 모습 만들기를 먼저 시작할게요.
        </p>

        <div className="mx-auto mt-6 flex max-w-[520px] flex-col items-center gap-4 rounded-[18px] border-[1.5px] border-brand bg-personalized p-5">
          <div className="relative size-[184px] overflow-hidden rounded-[14px] border border-surface-border bg-white">
            <Image src={photoUrl} alt="선택한 강아지 사진 미리보기" fill unoptimized className="object-cover" />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onClearPhoto}
              className="h-[46px] cursor-pointer rounded-full border-[1.5px] border-surface-border bg-white px-5 text-[13.5px] font-bold text-foreground transition hover:border-brand"
            >
              다시 고르기
            </button>
            <button
              type="button"
              onClick={onConfirmPhoto}
              className="h-[46px] cursor-pointer rounded-full bg-brand px-6 text-[14px] font-bold text-white transition hover:bg-brand-hover"
            >
              이 사진으로 할게요
            </button>
          </div>
        </div>
      </div>
    );
  }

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
        {petName} 사진도 올려줄래요?
      </h1>
      <p className="mt-2 text-[14.5px] leading-[1.5] text-foreground-muted">
        다음 정보를 고르는 동안 3D 모습을 미리 만들고 있을게요.
      </p>

      <label className="mx-auto mt-6 flex max-w-[520px] cursor-pointer flex-col items-center gap-3 rounded-[18px] border-[1.5px] border-dashed border-[#d4c8be] bg-surface px-6 py-[26px] transition hover:border-brand hover:bg-personalized">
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
        <span className="relative flex size-[148px] items-center justify-center overflow-hidden rounded-[14px] border border-surface-border bg-white">
          <Image
            src="/onboarding/guide-silhouette.png"
            alt=""
            width={126}
            height={126}
            className="object-contain"
          />
          <svg
            viewBox="0 0 120 120"
            className="pointer-events-none absolute inset-0 size-full"
            fill="none"
            stroke="#c8b8ab"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M16 28V16h12M92 16h12v12M104 92v12H92M28 104H16V92" />
          </svg>
        </span>
        <span className="text-[15px] font-extrabold text-foreground">눌러서 사진 올리기</span>
        <span className="text-[12.5px] text-foreground-muted">
          JPG, PNG, WEBP · 2MB 이하 · 정면 전신 사진
        </span>
      </label>

      {photoError && (
        <p role="alert" className="mt-2.5 text-[12.5px] font-semibold text-danger">
          {photoError}
        </p>
      )}

      <div className="mx-auto mt-3.5 grid max-w-[520px] grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="사진 참고 안내">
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

      <div className="mt-5">
        <button
          type="button"
          onClick={onSkipPhoto}
          className="cursor-pointer text-[13.5px] font-semibold text-foreground-muted underline decoration-[#d8cdc5] underline-offset-4 transition hover:text-foreground hover:decoration-foreground"
        >
          지금 사진이 없어요
        </button>
      </div>
    </div>
  );
}
