"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PawChatIcon } from "./icons";

/** 헤더에서 커뮤니티를 여는 발바닥 말풍선 아이콘. isText: 글자 메뉴 헤더의 다른 버튼과 누르는 칸을 맞춘다. */
export function CommunityLink({ isText = false }) {
  const isCurrent = usePathname() === "/community";
  return (
    <Link href="/community" aria-label="커뮤니티" title="커뮤니티" aria-current={isCurrent ? "page" : undefined}
      className={isText ? "grid h-11 w-9 place-items-center rounded-full hover:bg-white/60 aria-[current=page]:bg-white/60 md:w-11" : "py-1 hover:opacity-80"}>
      <PawChatIcon className="size-[22px] text-brand" />
    </Link>
  );
}
