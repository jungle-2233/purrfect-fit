"use client";

import { Fragment } from "react";
import { LoginCard } from "@/components/LoginCard";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { MemberInfoCard } from "./MemberInfoCard";
import { MyPageFrame } from "./MyPageFrame";
import { PasswordCard } from "./PasswordCard";

/** 이름과 비밀번호를 고치는 칸. 판매자센터의 회원 정보도 이것을 쓴다. */
export function MemberInfo() {
  const { session } = useMockSession();
  // session만으로는 로그인 전인지 확인 중인지 알 수 없어, 그 둘은 강아지 정보로 가린다.
  const dog = useDogProfile();

  if (session) {
    return (
      <Fragment key={session.userId}>
        <MemberInfoCard session={session} />
        <PasswordCard />
      </Fragment>
    );
  }
  if (dog.status === "failed") return <p role="alert">회원 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (dog.status === "ready" && dog.needsLogin) {
    return <LoginCard next="/my-page/settings">로그인하면 회원 정보를 보고 고칠 수 있어요.</LoginCard>;
  }
  return <p role="status">회원 정보를 불러오는 중이에요.</p>;
}

export function SettingsPage() {
  return (
    <MyPageFrame title="회원 정보">
      <MemberInfo />
    </MyPageFrame>
  );
}
