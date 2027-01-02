"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";

/**
 * 주문과 반려견 등록은 소비자 계정만 할 수 있다. 판매자 계정에는 안내를 보여 준다. 서버도 막는다.
 * allowSavedDog면 계정을 나누기 전에 반려견을 등록한 판매자에게는 그대로 보여 준다.
 */
export function BuyerOnly({ allowSavedDog = false, children }: { allowSavedDog?: boolean; children: ReactNode }) {
  const { session } = useMockSession();
  const profile = useDogProfile();
  const hasNoDog = profile.status === "ready" && !profile.dog;
  if (session?.accountType !== "seller" || (allowSavedDog && !hasNoDog)) return children;
  return (
    <main className="mx-auto w-full max-w-[440px] px-5 py-16 text-center">
      <h1 className="text-xl font-extrabold text-foreground">판매자 계정으로 로그인했어요</h1>
      <p className="mt-3 text-sm leading-6 text-foreground-muted">
        주문과 반려견 등록은 소비자 계정으로 할 수 있어요. 로그아웃한 뒤 소비자 계정으로 로그인해 주세요.
      </p>
      <Link href="/seller" className="mt-6 inline-flex h-11 items-center rounded-xl bg-brand px-5 text-sm font-bold text-white hover:bg-brand-hover">
        판매자센터로 가기
      </Link>
      <Link href="/login?type=buyer" className="mt-4 block text-sm font-bold text-foreground-muted underline underline-offset-4">
        다른 계정으로 로그인
      </Link>
    </main>
  );
}
