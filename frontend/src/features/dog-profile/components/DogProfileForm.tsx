"use client";

import { useEffect } from "react";
import { focusField } from "../focusField";
import { useDogProfile } from "../hooks/useDogProfile";
import { EditView } from "./EditView";
import { RegisterSteps } from "./RegisterSteps";

export function DogProfileForm() {
  const profile = useDogProfile();
  const { status, isNew } = profile;

  // 마이페이지의 "가슴둘레 넣기"처럼 /dog-profile#chestCm으로 오면 그 칸으로 간다.
  const isLoaded = status !== "loading" && status !== "loadFailed";
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (isLoaded && id) focusField(id);
  }, [isLoaded]);

  if (status === "loading") return <p role="status">프로필을 불러오는 중이에요.</p>;
  if (status === "loadFailed") {
    return <p role="alert">프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;
  }
  return isNew ? <RegisterSteps profile={profile} /> : <EditView profile={profile} />;
}
