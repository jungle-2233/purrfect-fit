"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUnreadLetter } from "@/entities/penpal/unreadLetter";
import { MailIcon } from "./icons";

/** 헤더에서 개개팅을 여는 편지 아이콘. 읽지 않은 편지가 있으면 빨간 점이 붙는다. isText: 글자 메뉴 헤더의 다른 버튼과 누르는 칸을 맞춘다. */
export function PenpalLink({ isText = false }) {
  const hasUnread = useUnreadLetter();
  const isCurrent = usePathname() === "/penpal";
  return (
    <Link href="/penpal" aria-label={hasUnread ? "개개팅, 읽지 않은 편지 있음" : "개개팅"} title="개개팅" aria-current={isCurrent ? "page" : undefined}
      className={isText ? "grid size-11 place-items-center rounded-full hover:bg-white/60 aria-[current=page]:bg-white/60" : "py-1 hover:opacity-80"}>
      <span className="relative">
        <MailIcon className="size-[22px] text-brand" />
        {hasUnread && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#d9291c] ring-2 ring-white" />}
      </span>
    </Link>
  );
}
