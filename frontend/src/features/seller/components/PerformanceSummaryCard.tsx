"use client";

import Link from "next/link";
import type { SellerPerformanceMetrics } from "../analyticsHelpers";

export function PerformanceSummaryCard({ metrics }: { metrics: SellerPerformanceMetrics }) {
  const maxRevenue = Math.max(1, ...metrics.dailySeries.map((d) => d.revenue));
  const stats = [
    { label: "평균 객단가", value: `${metrics.averageOrderValue.toLocaleString("ko-KR")}원` },
    { label: "배송 완료율", value: `${metrics.completionRate}%` },
    { label: "평균 평점", value: metrics.averageRating > 0 ? `${metrics.averageRating.toFixed(1)}점` : "-" },
    { label: "자동 답변율", value: `${metrics.autoReplyRate}%` },
  ];

  return (
    <section className="rounded-2xl border border-(--line) bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-base font-bold text-foreground">성과 요약</h2>
          <span className="text-xs text-(--sub)">주문 · 리뷰 · 응대 지표</span>
        </div>
        <Link
          href="/seller/analytics"
          className="text-xs font-bold text-(--brand) hover:underline"
        >
          성과 대시보드 ›
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col justify-between gap-1.5 rounded-xl border border-(--line) bg-(--field) px-3 py-3"
            >
              <span className="text-[11px] font-bold text-(--sub)">{stat.label}</span>
              <strong className="text-base font-extrabold text-foreground whitespace-nowrap">
                {stat.value}
              </strong>
            </div>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-personalized px-4 py-3">
          <span className="text-[11px] font-bold text-(--sub)">최근 7일 주문 추이</span>
          <div className="flex h-16 items-end gap-1.5" aria-label="최근 7일 매출 막대 그래프">
            {metrics.dailySeries.slice(-7).map((point) => {
              const heightPct =
                point.revenue > 0 ? Math.max(18, Math.round((point.revenue / maxRevenue) * 100)) : 10;
              return (
                <div
                  key={point.dateKey}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                >
                  <div className="flex w-full flex-1 items-end">
                    <div
                      title={`${point.label}: ${point.revenue.toLocaleString("ko-KR")}원 (${point.orderCount}건)`}
                      className={`w-full rounded-t-sm transition ${
                        point.revenue > 0 ? "bg-brand" : "bg-surface-border"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[9px] leading-none text-(--sub)">{point.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
