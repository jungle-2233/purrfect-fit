import Link from "next/link";
import { Card } from "@/components/Card";
import { needsSizeCheck, needsStock, sizeCheckPath } from "../productList";
import type { SellerDashboardBadges, SellerDashboardProduct } from "../types";

interface TodoRow {
  category: string;
  label: string;
  count: number;
  href?: string;
  actionLabel?: string;
}

export function UrgentRequestsCard({ badges, products }: { badges: SellerDashboardBadges; products: SellerDashboardProduct[] }) {
  const toCheck = products.filter(needsSizeCheck);
  const toFill = products.filter(needsStock).length;
  const rows: TodoRow[] = [
    {
      category: "주문",
      label:
        badges.pendingOrders > 0 && badges.preparingOrders > 0
          ? `신규 ${badges.pendingOrders}건 · 발송 대기 ${badges.preparingOrders}건`
          : badges.pendingOrders > 0
            ? `신규 주문 ${badges.pendingOrders}건`
            : `발송 대기 ${badges.preparingOrders}건`,
      count: badges.pendingOrders + badges.preparingOrders,
      href: "/seller/orders",
      actionLabel: "주문 처리하기 ›",
    },
    {
      category: "상품 문의",
      label: `미답변 문의 ${badges.pendingQna}건`,
      count: badges.pendingQna,
    },
    {
      category: "리뷰",
      label: `미답변 리뷰 ${badges.unansweredReviews}건`,
      count: badges.unansweredReviews,
      href: "/seller/reviews",
      actionLabel: "답글 달기 ›",
    },
    {
      category: "재고",
      label: `품절된 상품 ${toFill}개`,
      count: toFill,
      href: "/seller/products?status=sold_out",
      actionLabel: "재고 채우기 ›",
    },
    {
      category: "상품",
      label: `사이즈 확인 ${toCheck.length}건`,
      count: toCheck.length,
      href: toCheck[0] && sizeCheckPath(toCheck[0].productId),
      actionLabel: "사이즈 확인하기 ›",
    },
  ].filter((row) => row.count > 0);

  return (
    <Card title={`확인 필요한 항목 (${rows.length})`}>
      {rows.length === 0 ? (
        <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-xs text-(--sub)">
          지금 처리할 항목이 없어요.
        </p>
      ) : (
        <ul className="divide-y divide-(--line)">
          {rows.map((row) => {
            const inner = (
              <>
                <div className="flex min-w-0 items-center gap-4">
                  <span className="w-16 shrink-0 text-xs font-extrabold text-(--sub)">
                    {row.category}
                  </span>
                  <span className="truncate text-sm font-bold text-foreground">{row.label}</span>
                </div>
                {row.href ? (
                  <span className="shrink-0 text-xs font-bold text-(--brand)">
                    {row.actionLabel}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs font-semibold text-(--sub)">준비 중</span>
                )}
              </>
            );

            return (
              <li key={row.category}>
                {row.href ? (
                  <Link
                    href={row.href}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-3 transition hover:bg-(--field)"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-center justify-between gap-3 py-3">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
