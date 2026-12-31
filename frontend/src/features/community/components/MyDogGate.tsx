"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { mainButton } from "./styles";

/** 로그인한 보호자에게만 화면을 보여 준다. next는 로그인한 뒤 돌아올 주소다. */
export function MyDogGate({ next, children }: { next: string; children: (dog: DogProfile | null) => ReactNode }) {
  const profile = useDogProfile();
  if (profile.status === "loading") return <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">불러오는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="py-16 text-center text-[15px]">강아지 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (profile.needsLogin) return <AskFirst title="먼저 로그인해 주세요." href={`/login?next=${next}`} label="로그인하기" />;
  return children(profile.dog);
}

/** 이 화면을 쓰기 전에 할 일 하나를 안내한다. */
export function AskFirst({ title, href, label }: { title: string; href: string; label: string }) {
  return (
    <div className="flex flex-col items-center gap-5 py-16 text-center">
      <h1 className="text-[24px] font-bold tracking-[-0.03em] break-keep">{title}</h1>
      <Link href={href} className={mainButton}>{label}</Link>
    </div>
  );
}
