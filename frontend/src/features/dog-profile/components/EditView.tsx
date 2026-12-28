import { useEffect, useRef, useState, type ReactNode } from "react";
import type { useDogProfile } from "../hooks/useDogProfile";
import { AllergyCard } from "./AllergyCard";
import { BasicInfoCard } from "./BasicInfoCard";
import { MeasureCard } from "./MeasureCard";
import { MeasureHint } from "./MeasureHint";
import { PhotoCard } from "./PhotoCard";
import { PreferenceCard } from "./PreferenceCard";
import { SaveMessage } from "./SaveMessage";

export function EditView({ profile, menu }: { profile: ReturnType<typeof useDogProfile>; menu: ReactNode }) {
  const { status, photoError, form, errors, setField, photos, save } = profile;
  // 이 화면이 처음 나올 때 저장된 상태면 방금 등록을 마친 것이다.
  const [isJustRegistered, setIsJustRegistered] = useState(status === "saved" || status === "photoFailed");
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (isJustRegistered) title.current?.focus();
  }, [isJustRegistered]);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setIsJustRegistered(false);
        void save();
      }}
    >
      <h1 ref={title} tabIndex={-1} className="mb-6 text-[26px] leading-8 font-bold outline-none">아이 프로필</h1>
      {isJustRegistered && (
        <p role="status" className="-mt-3 mb-5 text-sm">{photoError || "등록했어요. 여기서 언제든 고칠 수 있어요."}</p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
        {menu}
        <div className="min-w-0">
          <div className="grid gap-4">
            <MeasureHint form={form} />
            <div className="grid items-start gap-4 md:grid-cols-2">
              <div className="grid gap-4">
                <PhotoCard photos={photos} />
                <BasicInfoCard form={form} errors={errors} setField={setField} />
              </div>
              <div className="grid gap-4">
                <AllergyCard form={form} errors={errors} setField={setField} />
                <PreferenceCard form={form} setField={setField} />
              </div>
            </div>
            <MeasureCard form={form} errors={errors} setField={setField} isOpen={false} />
          </div>
          <button
            type="submit"
            disabled={status === "saving" || photos.isLoading}
            className="mt-5 h-14 w-full cursor-pointer rounded-[18px] bg-(--brand) font-bold text-white disabled:opacity-60"
          >
            {status === "saving" ? "저장하는 중" : "저장하기"}
          </button>
          {!isJustRegistered && <SaveMessage status={status} photoError={photoError} />}
        </div>
      </div>
    </form>
  );
}
