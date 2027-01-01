import { useEffect, useRef, useState, type ReactNode } from "react";
import type { useDogProfile } from "../hooks/useDogProfile";
import { AllergyCard } from "./AllergyCard";
import { BasicInfoCard } from "./BasicInfoCard";
import { MeasureCard } from "./MeasureCard";
import { PhotoCard } from "./PhotoCard";
import { PreferenceCard } from "./PreferenceCard";
import { ProfileSummary } from "./ProfileSummary";
import { SaveMessage } from "./SaveMessage";

export function EditView({ profile, menu }: { profile: ReturnType<typeof useDogProfile>; menu: ReactNode }) {
  const { status, photoError, isChanged, form, errors, setField, photos, photosLockedUntil, save } = profile;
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
          {/* 아래에 붙은 저장 막대가 Tab으로 옮겨 간 칸을 가리지 않게 한다 */}
          <div className="grid gap-4 [&_:is(input,select,button)]:scroll-mb-28">
            <ProfileSummary form={form} />
            <PhotoCard photos={photos} lockedUntil={photosLockedUntil} />
            <div className="grid gap-4 md:grid-cols-2">
              <BasicInfoCard form={form} errors={errors} setField={setField} />
              <MeasureCard form={form} errors={errors} setField={setField} />
              <AllergyCard form={form} errors={errors} setField={setField} />
              <PreferenceCard form={form} setField={setField} />
            </div>
          </div>
          <div className="shadow-pawfit sticky bottom-4 z-10 mt-4 flex items-center justify-between gap-3 rounded-2xl border border-(--line) bg-white py-3 pr-3 pl-5">
            <div className="min-w-0 text-[13px] text-(--sub)">
              {!isJustRegistered && <SaveMessage status={status} photoError={photoError} />}
              {(status === "ready" || isJustRegistered) && <p>{isChanged ? "아직 저장하지 않은 내용이 있어요." : "바꾼 내용이 없어요."}</p>}
            </div>
            <button
              type="submit"
              disabled={status === "saving" || photos.isLoading || photos.isFrontChecking}
              className="h-[52px] w-32 shrink-0 cursor-pointer rounded-2xl bg-(--brand) font-bold text-white disabled:opacity-60 sm:w-56"
            >
              {status === "saving" ? "저장하는 중" : "저장하기"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
