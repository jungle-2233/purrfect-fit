"use client";

import Link from "next/link";
import { useSellerDashboard } from "../hooks/useSellerDashboard";
import type { SellerDashboardKpis } from "../types";
import { DashboardError } from "./DashboardError";
import { SellerFrame } from "./SellerFrame";
import { DashboardSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";
import { UrgentRequestsCard } from "./UrgentRequestsCard";

function KpiTiles({ kpis }: { kpis: SellerDashboardKpis }) {
  const tiles = [
    { label: "신규 주문", count: kpis.todayNewOrders, tone: "text-(--brand)" },
    { label: "발송 대기", count: kpis.preparingOrders, tone: "text-foreground" },
    { label: "미답변 문의", count: kpis.unansweredQna, tone: "text-(--danger)" },
    {
      label: "미답변 리뷰",
      count: kpis.unansweredReviews,
      tone: "text-(--brand)",
      href: "/seller/reviews",
    },
  ];

  return (
    <section className="rounded-2xl border border-(--line) bg-white p-5">
      <h2 className="mb-3 text-base font-bold text-foreground">스토어 현황 요약</h2>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {tiles.map((tile) => {
          const content = (
            <>
              <span className="text-xs font-semibold text-(--sub)">{tile.label}</span>
              <strong
                className={`text-xl font-extrabold ${tile.count > 0 ? tile.tone : "text-foreground"}`}
              >
                {tile.count}
              </strong>
            </>
          );
          if (tile.href) {
            return (
              <Link
                key={tile.label}
                href={tile.href}
                className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-(--field) px-3.5 py-3 transition hover:border-(--brand)"
              >
                {content}
              </Link>
            );
          }
          return (
            <div
              key={tile.label}
              className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-(--field) px-3.5 py-3"
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SellerDashboard() {
  const { data, error, reload } = useSellerDashboard();
  return (
    <SellerFrame {...SELLER_PAGE_META.dashboard} storeName={data?.store.storeName} badges={data?.badges} activeHref="/seller">
      {data ? (
        <>
          <KpiTiles kpis={data.kpis} />
          <UrgentRequestsCard badges={data.badges} products={data.products} />
        </>
      ) : error ? <DashboardError title="대시보드를 불러오지 못했어요" error={error} onRetry={reload} />
        : <DashboardSkeletonBody />}
    </SellerFrame>
  );
}
