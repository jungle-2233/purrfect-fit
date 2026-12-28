"use client";

import { useEffect, type ReactNode } from "react";
import { LoginCard } from "@/components/LoginCard";
import { focusField } from "../focusField";
import { useDogProfile } from "../hooks/useDogProfile";
import { EditView } from "./EditView";
import { RegisterSteps } from "./RegisterSteps";

/** menu는 마이페이지 화면들과 같은 왼쪽 메뉴다. features끼리 불러올 수 없어 페이지에서 받는다. */
export function DogProfileForm({ menu }: { menu: ReactNode }) {
  const profile = useDogProfile();
  const { status, isNew } = profile;

  // 마이페이지의 "가슴둘레 넣기"처럼 /dog-profile#chestCm으로 오면 그 칸으로 간다.
  const isLoaded = status !== "loading" && status !== "loadFailed" && status !== "loginRequired";
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (isLoaded && id) focusField(id);
  }, [isLoaded]);

  if (status === "loading") return <p role="status">프로필을 불러오는 중이에요.</p>;
  if (status === "loadFailed") {
    return <p role="alert">프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;
  }
  if (status === "loginRequired") {
    return (
      <>
        <h1 className="mb-6 text-[26px] leading-8 font-bold">아이 프로필</h1>
        <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
          {menu}
          <LoginCard next="/dog-profile">로그인하면 아이 프로필을 등록하고 고칠 수 있어요.</LoginCard>
        </div>
      </>
    );
  }
  return (
    <>
      {isNew ? <RegisterSteps profile={profile} menu={menu} /> : <EditView profile={profile} menu={menu} />}
      {profile.dialog}
    </>
  );
}
