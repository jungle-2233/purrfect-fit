"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

/** href가 없으면 아직 만들지 않은 화면이다. */
const MENU: { label: string; icon: IconName; href?: string }[] = [
  { label: "자유", icon: "photo", href: "/community" },
  { label: "질문 (Q&A)", icon: "ask", href: "/community/questions" },
  { label: "정보", icon: "book" },
  { label: "건강·케어", icon: "care", href: "/community/care" },
  { label: "상담", icon: "vet", href: "/community/consults" },
];

const itemStyle = "flex min-h-[58px] w-full flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-[12px] leading-tight";

/** 휴대폰에서는 위쪽에 한 줄로, 넓은 화면에서는 왼쪽에 세로로 놓인다. */
export function CommunityMenu() {
  const pathname = usePathname();
  return (
    <nav aria-label="커뮤니티 메뉴" className="rounded-[18px] bg-white p-2 md:sticky md:top-4 md:w-[88px] md:shrink-0">
      <ul className="grid grid-cols-5 gap-1 md:grid-cols-1">
        {MENU.map(({ label, icon, href }) => (
          <li key={label}>
            {href ? (
              <Link href={href} aria-current={(href === "/community" ? pathname === href : pathname.startsWith(href)) ? "page" : undefined}
                className={`${itemStyle} text-foreground-muted hover:bg-surface aria-[current]:bg-surface-muted aria-[current]:font-bold aria-[current]:text-foreground`}>
                <Icon name={icon} className="size-6" />
                {label}
              </Link>
            ) : (
              <span className={`${itemStyle} text-foreground-muted`}>
                <Icon name={icon} className="size-6 opacity-50" />
                <span>{label}<span className="block text-[11px]">준비 중</span></span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
