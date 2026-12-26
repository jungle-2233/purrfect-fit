"use client";

import Link from "next/link";
import type { SellerDashboardKpis, SellerOrder, SellerUrgentRequest } from "../types";
import { humanizeSellerText } from "../formatters";
import { SellerStatusBadge } from "./SellerStatusBadge";

function formatTodayKorean(): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
}

/** Cafe24 스타일 한 줄 `오늘의 할 일` 타일 바: 주문 흐름(왼쪽)과 고객·상품 응대(오른쪽)를 색으로 구분 */
export function TodayTodoBar({
  kpis,
  orders,
}: {
  kpis: SellerDashboardKpis;
  orders: SellerOrder[];
}) {
  const shippingCount = orders.filter((o) => o.status === "shipping").length;
  const orderTiles = [
    { label: "신규 주문", count: kpis.todayNewOrders, href: "/seller/orders", accent: kpis.todayNewOrders > 0 },
    { label: "발송 대기", count: kpis.preparingOrders, href: "/seller/orders", accent: kpis.preparingOrders > 0 },
    { label: "배송 중", count: shippingCount, href: "/seller/orders", accent: false },
  ];
  const opsTiles = [
    { label: "미답변 Q&A", count: kpis.unansweredQna, href: "/seller/qna", accent: kpis.unansweredQna > 0 },
    { label: "수정 제안", count: kpis.pendingInspections, href: "/seller/inspections", accent: kpis.pendingInspections > 0 },
  ];

  return (
    <section className="rounded-2xl border border-(--line) bg-white p-5">
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-bold text-foreground">오늘의 할 일</h2>
        <span className="text-xs text-(--sub)">{formatTodayKorean()}</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {orderTiles.map((tile) => (
          <Link
            key={tile.label}
            href={tile.href}
            className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-personalized px-3.5 py-3 transition hover:border-(--brand)"
          >
            <span className="text-xs font-semibold text-(--sub)">{tile.label}</span>
            <strong className={`text-xl font-extrabold ${tile.accent ? "text-(--brand)" : "text-foreground"}`}>
              {tile.count}
            </strong>
          </Link>
        ))}

        {opsTiles.map((tile) => (
          <Link
            key={tile.label}
            href={tile.href}
            className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-danger-soft/45 px-3.5 py-3 transition hover:border-(--danger)"
          >
            <span className="text-xs font-semibold text-(--sub)">{tile.label}</span>
            <strong className={`text-xl font-extrabold ${tile.accent ? "text-(--danger)" : "text-foreground"}`}>
              {tile.count}
            </strong>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Cafe24 `order/DashboardMain` 패턴: 구분 | 오늘 | 누적 | 바로가기 요약표 + 확인 필요 리스트 */
export function DashboardWidgets({
  orders,
  requests,
}: {
  orders: SellerOrder[];
  requests: SellerUrgentRequest[];
}) {
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const isToday = (iso: string) => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return false;
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(parsed) === todayKey;
  };

  const todayOrders = orders.filter((o) => isToday(o.createdAt));
  const todayTotal = todayOrders.reduce((sum, o) => sum + o.total, 0);
  const allTotal = orders.reduce((sum, o) => sum + o.total, 0);
  const deliveredOrders = orders.filter((o) => o.status === "delivered");
  const todayDelivered = deliveredOrders.filter((o) => isToday(o.createdAt));
  const activeOrders = orders.filter((o) => o.status === "new" || o.status === "preparing");
  const todayActive = activeOrders.filter((o) => isToday(o.createdAt));

  const summaryRows = [
    {
      label: "총 주문 금액",
      todayValue: `${todayTotal.toLocaleString("ko-KR")}원`,
      todaySub: `${todayOrders.length}건`,
      allValue: `${allTotal.toLocaleString("ko-KR")}원`,
      allSub: `${orders.length}건`,
      href: "/seller/orders",
      accent: "border-l-(--brand)",
    },
    {
      label: "발주 · 발송 대기",
      todayValue: `${todayActive.length}건`,
      todaySub: "처리 필요",
      allValue: `${activeOrders.length}건`,
      allSub: "미발송 합계",
      href: "/seller/orders",
      accent: "border-l-warn",
    },
    {
      label: "배송 완료",
      todayValue: `${todayDelivered.length}건`,
      todaySub: "금일 완료",
      allValue: `${deliveredOrders.length}건`,
      allSub: "누적 완료",
      href: "/seller/orders",
      accent: "border-l-safe",
    },
  ];

  const sortedRequests = [...requests].sort((a, b) => {
    const priority: Record<SellerUrgentRequest["type"], number> = {
      ingredient_check: 0,
      fit_correction: 1,
      ai_extract: 2,
    };
    return priority[a.type] - priority[b.type];
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="flex flex-col gap-3 rounded-2xl border border-(--line) bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">매출 · 주문 현황</h2>
          <Link href="/seller/orders" className="text-xs font-bold text-(--brand) hover:underline">
            전체 주문 ›
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-(--line) bg-(--field) text-(--sub)">
                <th className="px-3 py-2 font-bold">구분</th>
                <th className="px-3 py-2 text-right font-bold">오늘</th>
                <th className="px-3 py-2 text-right font-bold">누적</th>
                <th className="px-2 py-2 text-right font-bold">이동</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--line)">
              {summaryRows.map((row) => (
                <tr key={row.label}>
                  <td className={`border-l-[3px] ${row.accent} px-3 py-3 font-bold text-foreground`}>
                    {row.label}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <strong className="text-sm font-extrabold text-(--brand)">{row.todayValue}</strong>
                    <span className="block text-[11px] text-(--sub)">{row.todaySub}</span>
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <strong className="text-sm font-bold text-foreground">{row.allValue}</strong>
                    <span className="block text-[11px] text-(--sub)">{row.allSub}</span>
                  </td>
                  <td className="px-2 py-3 text-right whitespace-nowrap">
                    <Link
                      href={row.href}
                      className="rounded-md border border-(--line) bg-white px-2 py-1 text-[11px] font-bold text-(--sub) hover:border-(--brand) hover:text-(--brand)"
                    >
                      보기
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-(--line) bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">
            확인 필요한 상품 · 문의 ({sortedRequests.length})
          </h2>
          <Link href="/seller/qna" className="text-xs font-bold text-(--brand) hover:underline">
            문의 처리 ›
          </Link>
        </div>

        {sortedRequests.length === 0 ? (
          <p className="flex flex-1 items-center justify-center rounded-xl bg-(--field) px-4 py-8 text-xs text-(--sub)">
            지금 확인이 필요한 항목이 없어요.
          </p>
        ) : (
          <ul className="divide-y divide-(--line)">
            {sortedRequests.slice(0, 4).map((request) => (
              <li key={request.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <SellerStatusBadge
                      tone={request.severity}
                      label={
                        request.type === "ingredient_check"
                          ? "상품 문의"
                          : request.type === "fit_correction"
                            ? "실착 제안"
                            : "정보 확인"
                      }
                    />
                    <span className="truncate text-xs font-bold text-foreground">
                      {humanizeSellerText(request.title)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-(--sub)">{request.productName}</p>
                </div>
                <Link
                  href={request.targetHref}
                  className="shrink-0 rounded-lg border border-(--line) bg-white px-2.5 py-1 text-[11px] font-bold text-(--brand) hover:border-(--brand) hover:bg-(--chip)"
                >
                  처리
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
