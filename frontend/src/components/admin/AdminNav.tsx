"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/admin/penpal-reports", label: "개개팅 신고" },
  { href: "/admin/walk-reports", label: "산책 모임 신고" },
];

/** 관리자 화면끼리 오가는 메뉴 */
export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="관리자 메뉴" className="flex gap-5 border-b border-surface-border text-sm font-bold">
      {PAGES.map(({ href, label }) => {
        const isHere = pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={isHere ? "page" : undefined}
            className={`-mb-px inline-flex min-h-11 items-center border-b-2 ${isHere ? "border-brand text-brand" : "border-transparent text-foreground-muted hover:text-brand"}`}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
