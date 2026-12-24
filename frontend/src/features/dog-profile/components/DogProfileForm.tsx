"use client";

import { useEffect } from "react";
import { useDogProfile } from "../hooks/useDogProfile";
import { AllergyCard } from "./AllergyCard";
import { BasicInfoCard } from "./BasicInfoCard";
import { Card } from "@/components/Card";
import { MeasureCard } from "./MeasureCard";
import { PhotoCard } from "./PhotoCard";
import { PreferenceCard } from "./PreferenceCard";

export function DogProfileForm() {
  const { status, isNew, form, errors, setField, pickPhoto, save } = useDogProfile();

  // 마이페이지의 "가슴둘레 넣기"처럼 /dog-profile#chestCm으로 오면 그 칸으로 간다.
  const isLoaded = status !== "loading" && status !== "loadFailed";
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!isLoaded || !id) return;
    (document.getElementById(id) ?? document.getElementsByName(id)[0])?.focus();
  }, [isLoaded]);

  if (status === "loading") return <p role="status">프로필을 불러오는 중이에요.</p>;
  if (status === "loadFailed") {
    return <p role="alert">프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h1 className="mb-6 text-[26px] leading-8 font-bold">
        {isNew ? "아이 프로필 등록" : "아이 프로필"}
      </h1>
      <div className="grid items-start gap-6 lg:grid-cols-[380px_1fr]">
        <div className="grid gap-4">
          <PhotoCard photoUrl={form.photoUrl} name={form.name} error={errors.photoUrl} onPick={pickPhoto} />
          <Card title="만들어진 모습">
            <div className="flex h-[172px] items-center justify-center rounded-[14px] bg-(--page)">
              <p className="text-[13px] text-(--sub)">
                {form.photoUrl ? "아직 만들어진 모습이 없어요" : "사진을 올리면 여기에 보여요"}
              </p>
            </div>
            <p className="mt-2.5 text-[13px] text-(--sub)">메인 화면에서 이 모습으로 만나요</p>
          </Card>
        </div>
        <div className="grid gap-x-3 gap-y-4 md:grid-cols-2">
          <BasicInfoCard form={form} errors={errors} setField={setField} />
          <MeasureCard form={form} errors={errors} setField={setField} isNew={isNew} />
          <AllergyCard form={form} errors={errors} setField={setField} />
          <PreferenceCard form={form} setField={setField} />
          <div className="md:col-start-2">
            <button
              type="submit"
              disabled={status === "saving"}
              className="h-16 w-full cursor-pointer rounded-[18px] bg-(--brand) text-base font-bold text-white disabled:opacity-60"
            >
              {status === "saving" ? "저장하는 중" : "저장하기"}
            </button>
            <p role="status" className="mt-2 text-center text-[13px]">
              {status === "saved" && "저장했어요."}
              {status === "saveFailed" && "저장하지 못했어요. 사진이 크면 더 작은 사진으로 바꿔 주세요."}
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}
