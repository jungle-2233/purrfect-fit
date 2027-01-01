"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { groupConsults } from "../consults";
import { placeTodos } from "../placeTodos";
import { waitingOf } from "../reservations";
import type { SellerDashboardBadges } from "../types";
import { useConsults } from "./consults/ConsultContext";
import { usePlace } from "./place/PlaceContext";
import { useReservations } from "./reservations/ReservationContext";

interface UpcomingMenuItem {
  label: string;
}

interface SellerMenuGroup {
  title: string;
  items: {
    label: string;
    href?: string;
    badgeKey?: keyof SellerDashboardBadges;
    count?: number;
    isUpcoming?: boolean;
  }[];
}

const MENU_GROUPS: SellerMenuGroup[] = [
  {
    title: "주문 · 배송",
    items: [
      { label: "주문 · 발송 관리", href: "/seller/orders", badgeKey: "pendingOrders" },
      { label: "취소 · 교환 · 반품", isUpcoming: true },
    ],
  },
  {
    title: "고객 응대",
    items: [
      { label: "상품 문의 (Q&A)", isUpcoming: true },
      { label: "리뷰 관리", href: "/seller/reviews", badgeKey: "unansweredReviews" },
    ],
  },
  {
    title: "상품 관리",
    items: [
      { label: "상품 목록", href: "/seller#products", badgeKey: "pendingInspections" },
      { label: "상품 등록", isUpcoming: true },
      { label: "수정 제안", isUpcoming: true },
      { label: "상품 일괄 등록", isUpcoming: true },
    ],
  },
  {
    title: "정산",
    items: [{ label: "정산 · 부가세", isUpcoming: true }],
  },
];

const UPCOMING_TOP_ITEMS: UpcomingMenuItem[] = [{ label: "성과 대시보드" }];

const ROW_CLASS =
  "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] transition";

const UPCOMING_BADGE = (
  <span className="shrink-0 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] leading-none font-bold text-brand-soft">
    준비 중
  </span>
);

export function SellerMenu({
  badges,
  activeHref,
}: {
  badges?: Partial<SellerDashboardBadges>;
  activeHref?: string;
}) {
  const pathname = usePathname();
  const { place } = usePlace();
  const { reservations = [], now } = useReservations();
  const { consults } = useConsults();
  const waiting = consults && groupConsults(consults);
  const groups: SellerMenuGroup[] = waiting
    ? [{ title: "상담", items: [{ label: "건강 상담", href: "/seller", count: waiting.writing.length + waiting.claimable.length }] }]
    : place
    ? [
        { title: "예약", items: [{ label: "예약 관리", href: "/seller/reservations", count: waitingOf(reservations, now).length }] },
        { title: "가게 관리", items: [...placeTodos(place), { label: "사진", href: "/seller/photos" }] },
      ]
    : MENU_GROUPS;
  const currentHref = activeHref ?? pathname;
  const isDashboardActive = currentHref === "/seller";

  return (
    <nav aria-label="판매자센터 메뉴" className="flex flex-col gap-4 p-3 text-surface">
      {/* 병원은 첫 화면이 건강 상담이라 홈을 따로 두지 않는다 */}
      {!consults && <div className="grid gap-0.5">
        <Link
          href="/seller"
          aria-current={isDashboardActive ? "page" : undefined}
          className={`${ROW_CLASS} font-bold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:text-brand-hover`}
        >
          <span>{place ? "홈" : "홈 대시보드"}</span>
        </Link>
        {!place && UPCOMING_TOP_ITEMS.map(({ label }) => (
          <span
            key={label}
            aria-disabled="true"
            className={`${ROW_CLASS} cursor-default font-semibold text-surface/60`}
          >
            <span className="min-w-0 truncate">{label}</span>
            {UPCOMING_BADGE}
          </span>
        ))}
      </div>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
        {groups.map(({ title, items }) => (
          <div key={title} className="grid gap-1">
            <h2 className="px-3 text-[11px] font-bold tracking-wide text-brand-soft">
              {title}
            </h2>
            <ul className="grid gap-0.5">
              {items.map(({ label, href, badgeKey, count = 0, isUpcoming }) => {
                if (isUpcoming || !href) {
                  return (
                    <li key={label}>
                      <span
                        aria-disabled="true"
                        className={`${ROW_CLASS} cursor-default font-semibold text-surface/60`}
                      >
                        <span className="min-w-0 truncate">{label}</span>
                        {UPCOMING_BADGE}
                      </span>
                    </li>
                  );
                }

                const badgeCount = badgeKey && badges ? (badges[badgeKey] ?? 0) : count;
                const isActive = href !== "/seller#products" && currentHref === href;
                return (
                  <li key={label}>
                    <Link
                      href={href}
                      aria-current={isActive ? "page" : undefined}
                      className={`${ROW_CLASS} font-semibold text-surface hover:bg-white/10 aria-[current=page]:bg-background aria-[current=page]:text-brand-hover`}
                    >
                      <span className="min-w-0 truncate">{label}</span>
                      {badgeCount > 0 && (
                        <span className="shrink-0 rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] leading-none font-bold text-warn">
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
    </nav>
  );
}
