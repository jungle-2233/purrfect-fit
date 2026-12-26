"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SellerDashboardBadges } from "../types";

const UPCOMING_LABELS = [
  "리뷰 관리",
  "주문 · 발송 관리",
  "상품 문의 (Q&A)",
  "상품 등록",
  "수정 제안",
  "성과 대시보드",
];

const ROW_CLASS =
  "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] transition";

export function SellerMenu({
  badges,
  activeHref,
}: {
  badges?: Partial<SellerDashboardBadges>;
  activeHref?: string;
}) {
  const pathname = usePathname();
  const isDashboardActive = (activeHref ?? pathname) === "/seller";

  return (
    <nav
      aria-label="판매자센터 메뉴"
      className="flex flex-col gap-4 p-3 text-surface lg:min-h-full lg:justify-between"
    >
      <div className="grid gap-1">
        <Link
          href="/seller"
          aria-current={isDashboardActive ? "page" : undefined}
          className={`${ROW_CLASS} font-bold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:text-brand-hover`}
        >
          <span>홈 대시보드</span>
        </Link>
        <Link
          href="/seller#products"
          className={`${ROW_CLASS} font-semibold text-surface hover:bg-white/10`}
        >
          <span>상품 목록</span>
          {badges && badges.pendingInspections ? (
            <span className="shrink-0 rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] leading-none font-bold text-warn">
              {badges.pendingInspections}
            </span>
          ) : null}
        </Link>
      </div>

      <div className="hidden border-t border-white/15 pt-3 lg:block">
        <p className="px-3 text-[11px] font-bold text-brand-soft">순차 추가 예정</p>
        <p className="mt-1 px-3 text-[11px] leading-5 text-brand-soft/85">
          {UPCOMING_LABELS.join(" · ")}
        </p>
      </div>
    </nav>
  );
}
