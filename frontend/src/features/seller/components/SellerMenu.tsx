"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SellerDashboardBadges } from "../types";

type BadgeKey = keyof SellerDashboardBadges;

interface SellerMenuItem {
  label: string;
  href: string;
  badgeKey?: BadgeKey;
  badgeTone?: "brand" | "warn";
}

interface SellerMenuGroup {
  title: string;
  items: SellerMenuItem[];
}

/** ESM Plus · Cafe24 운영 중심 메뉴: 홈 → 주문·배송 → 고객 응대 → 상품 관리 */
const MENU_GROUPS: SellerMenuGroup[] = [
  {
    title: "주문 · 배송",
    items: [
      { label: "주문 · 발송 관리", href: "/seller/orders", badgeKey: "pendingOrders" },
    ],
  },
  {
    title: "고객 응대",
    items: [
      { label: "상품 문의 (Q&A)", href: "/seller/qna", badgeKey: "pendingQna" },
      { label: "리뷰 관리", href: "/seller/reviews" },
    ],
  },
  {
    title: "상품 관리",
    items: [
      { label: "상품 목록", href: "/seller#products" },
      { label: "상품 등록", href: "/seller/products/new" },
      {
        label: "수정 제안",
        href: "/seller/inspections",
        badgeKey: "pendingInspections",
        badgeTone: "warn",
      },
    ],
  },
];

const UPCOMING_LABELS = ["상품 일괄 등록", "취소 · 교환 · 반품", "정산 · 부가세"];

const ROW_CLASS =
  "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] transition";

function isMenuItemActive(href: string, currentPath: string, activeHref?: string): boolean {
  const normalizedActive = activeHref?.split("?")[0];
  if (normalizedActive) {
    return href === normalizedActive;
  }
  return href === currentPath;
}

export function SellerMenu({
  badges,
  activeHref,
}: {
  badges?: Partial<SellerDashboardBadges>;
  activeHref?: string;
}) {
  const pathname = usePathname();
  const isDashboardActive = isMenuItemActive("/seller", pathname, activeHref);
  const isAnalyticsActive = isMenuItemActive("/seller/analytics", pathname, activeHref);

  return (
    <nav
      aria-label="판매자센터 메뉴"
      className="flex flex-col gap-4 p-3 text-surface lg:min-h-full lg:justify-between"
    >
      <div className="grid gap-4">
        <div className="grid gap-0.5">
          <Link
            href="/seller"
            aria-current={isDashboardActive ? "page" : undefined}
            className={`${ROW_CLASS} font-bold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:text-brand-hover`}
          >
            <span>홈 대시보드</span>
          </Link>
          <Link
            href="/seller/analytics"
            aria-current={isAnalyticsActive ? "page" : undefined}
            className={`${ROW_CLASS} font-bold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:text-brand-hover`}
          >
            <span>성과 대시보드</span>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
          {MENU_GROUPS.map(({ title, items }) => (
            <div key={title} className="grid gap-1">
              <h2 className="px-3 text-[11px] font-bold tracking-wide text-brand-soft">
                {title}
              </h2>
              <ul className="grid gap-0.5">
                {items.map(({ label, href, badgeKey, badgeTone }) => {
                  const badgeCount = badgeKey && badges ? (badges[badgeKey] ?? 0) : 0;
                  const active = isMenuItemActive(href, pathname, activeHref);
                  const badgeClass = active
                    ? "bg-brand-hover text-background"
                    : badgeTone === "warn"
                      ? "bg-warn-soft text-warn"
                      : "bg-white/20 text-white";

                  return (
                    <li key={label}>
                      <Link
                        href={href}
                        aria-current={active ? "page" : undefined}
                        className={`${ROW_CLASS} font-semibold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:font-bold aria-[current=page]:text-brand-hover`}
                      >
                        <span className="min-w-0 truncate">{label}</span>
                        {badgeCount > 0 && (
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-none font-bold ${badgeClass}`}
                          >
                            {badgeCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div className="hidden border-t border-white/15 pt-3 lg:block">
        <p className="px-3 text-[11px] font-bold text-brand-soft">준비 중 기능</p>
        <p className="mt-1 px-3 text-[11px] leading-5 text-brand-soft/85">
          {UPCOMING_LABELS.join(" · ")}
        </p>
      </div>
    </nav>
  );
}
