"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MailIcon } from "./icons";

// shortcut: 새 편지가 와도 표시가 없다. 개개팅과 알림 API가 생기면 빨간 점을 넣는다.
/** 헤더에서 개개팅을 여는 편지 아이콘. isText: 글자 메뉴 헤더의 다른 버튼과 누르는 칸을 맞춘다. */
export function PenpalLink({ isText = false }) {
  const isCurrent = usePathname() === "/penpal";
  return (
    <Link href="/penpal" aria-label="개개팅" title="개개팅" aria-current={isCurrent ? "page" : undefined}
      className={isText ? "grid size-11 place-items-center rounded-full hover:bg-white/60 aria-[current=page]:bg-white/60" : "py-1 hover:opacity-80"}>
      <MailIcon className="size-[22px] text-brand" />
    </Link>
  );
}
