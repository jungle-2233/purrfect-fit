"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { DogProfile } from "@/entities/pet/types";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { mainButton } from "./styles";

type Props = { profile: ReturnType<typeof useDogProfile>; children: (dog: DogProfile) => ReactNode };

/** 글에는 견종과 몸무게를 함께 올리므로, 로그인하고 아이를 등록한 보호자에게만 쓰는 칸을 보여 준다. */
export function WriterGate({ profile, children }: Props) {
  const pathname = usePathname();
  if (profile.status === "loading") return <p className="text-[15px] text-foreground-muted">아이 정보를 불러오는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="text-[15px]">아이 정보를 불러오지 못했어요. 새로고침해 주세요.</p>;
  const { dog } = profile;
  if (!dog) {
    const link = profile.needsLogin ? { href: `/login?next=${pathname}`, label: "로그인하기" } : { href: "/dog-profile", label: "강아지 등록하기" };
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-4">
        <p className="text-[15px]">{profile.needsLogin ? "로그인하면 글을 쓸 수 있어요." : "먼저 강아지를 등록해 주세요."}</p>
        <Link href={link.href} className={mainButton}>{link.label}</Link>
      </div>
    );
  }
  return children(dog);
}
