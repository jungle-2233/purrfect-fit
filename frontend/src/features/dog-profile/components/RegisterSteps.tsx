import { useRef, useState, type ReactNode } from "react";
import type { useDogProfile } from "../hooks/useDogProfile";
import { AllergyCard } from "./AllergyCard";
import { BasicInfoCard } from "./BasicInfoCard";
import { MeasureCard } from "./MeasureCard";
import { PhotoCard } from "./PhotoCard";
import { SaveMessage } from "./SaveMessage";

const steps = ["기본 정보", "알레르기", "사진과 치수"];

export function RegisterSteps({ profile, menu }: { profile: ReturnType<typeof useDogProfile>; menu: ReactNode }) {
  const { status, photoError, form, errors, setField, photos, checkStep, save } = profile;
  const [step, setStep] = useState(1);
  const progress = useRef<HTMLParagraphElement>(null);
  const isLast = step === steps.length;
  const isLastEmpty = form.images.length === 0 && ![form.neckCm, form.chestCm, form.backCm, form.weightKg].some((text) => text.trim());

  function goTo(next: number) {
    setStep(next);
    progress.current?.focus();
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (isLast) void save();
        else if (checkStep(step)) goTo(step + 1);
      }}
    >
      <h1 className="mb-6 text-[26px] leading-8 font-bold">아이 프로필 등록</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
        {menu}
        <div className="max-w-[640px] min-w-0">
          <p ref={progress} tabIndex={-1} className="text-[13px] text-(--sub) outline-none">
            {`${step} / ${steps.length} · ${steps[step - 1]}`}
          </p>
          <div aria-hidden className="mt-2 mb-5 flex gap-1.5">
            {steps.map((name, index) => (
              <span key={name} className={`h-1 flex-1 rounded-full ${index < step ? "bg-(--brand)" : "bg-(--chip)"}`} />
            ))}
          </div>
          <div className="grid gap-4">
            {step === 1 && <BasicInfoCard form={form} errors={errors} setField={setField} />}
            {step === 2 && <AllergyCard form={form} errors={errors} setField={setField} />}
            {isLast && (
              <>
                <PhotoCard photos={photos} />
                <MeasureCard form={form} errors={errors} setField={setField} />
              </>
            )}
          </div>
          <div className="mt-5 flex gap-3">
            {step > 1 && (
              <button type="button" onClick={() => goTo(step - 1)} className="h-14 cursor-pointer rounded-[18px] border border-(--brand) bg-white px-6 font-bold">
                이전
              </button>
            )}
            <button
              type="submit"
              disabled={status === "saving" || photos.isLoading}
              onClick={(event) => {
                if (event.detail > 1) event.preventDefault(); // 두 번 눌러도 다음 단계를 건너뛰지 않게 한다.
              }}
              className="h-14 flex-1 cursor-pointer rounded-[18px] bg-(--brand) font-bold text-white disabled:opacity-60"
            >
              {!isLast ? "다음" : status === "saving" ? "저장하는 중" : isLastEmpty ? "건너뛰고 저장하기" : "저장하기"}
            </button>
          </div>
          <div className="mt-2 text-center text-[13px]">
            <SaveMessage status={status} photoError={photoError} />
          </div>
        </div>
      </div>
    </form>
  );
}
