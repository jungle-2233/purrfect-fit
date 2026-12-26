"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/Card";
import {
  computeSellerPerformance,
  type AnalyticsPeriod,
  type SellerPerformanceMetrics,
} from "../analyticsHelpers";
import {
  fetchSellerDashboard,
  fetchSellerOrders,
  fetchSellerQna,
  fetchSellerReviews,
} from "../api";
import type {
  SellerDashboardData,
  SellerOrder,
  SellerQnaSummary,
  SellerReviewsResponse,
} from "../types";
import { SellerFrame } from "./SellerFrame";
import { AnalyticsSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";

const PERIOD_OPTIONS: { value: AnalyticsPeriod; label: string }[] = [
  { value: "7d", label: "최근 7일" },
  { value: "30d", label: "최근 30일" },
  { value: "all", label: "전체" },
];

function AnalyticsKpiGrid({ metrics }: { metrics: SellerPerformanceMetrics }) {
  const items = [
    { label: "총 매출액", value: `${metrics.totalRevenue.toLocaleString("ko-KR")}원`, sub: `주문 ${metrics.orderCount}건 (배송비 포함)`, accent: true },
    { label: "평균 객단가", value: `${metrics.averageOrderValue.toLocaleString("ko-KR")}원`, sub: "주문 1건 기준", accent: false },
    { label: "배송 완료율", value: `${metrics.completionRate}%`, sub: "전체 주문 대비", accent: false },
    { label: "평균 평점", value: metrics.averageRating > 0 ? `${metrics.averageRating.toFixed(1)}점` : "-", sub: `자동 답변율 ${metrics.autoReplyRate}%`, accent: true },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="grid gap-1.5 rounded-2xl border border-(--line) bg-white p-4">
          <span className="text-xs font-bold text-(--sub)">{item.label}</span>
          <strong className={`text-2xl font-extrabold ${item.accent ? "text-(--brand)" : "text-foreground"}`}>
            {item.value}
          </strong>
          <span className="text-[11px] text-(--sub)">{item.sub}</span>
        </div>
      ))}
    </div>
  );
}

function DailySalesChart({ metrics }: { metrics: SellerPerformanceMetrics }) {
  const maxRevenue = Math.max(1, ...metrics.dailySeries.map((d) => d.revenue));
  return (
    <Card title="일별 매출 · 주문 추이">
      <div className="flex h-48 items-end gap-2 pt-4">
        {metrics.dailySeries.map((point) => {
          const heightPct =
            point.revenue > 0 ? Math.max(12, Math.round((point.revenue / maxRevenue) * 100)) : 4;
          return (
            <div key={point.dateKey} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="text-[10px] font-bold text-(--sub)">
                {point.orderCount > 0 ? `${point.orderCount}건` : ""}
              </span>
              <div className="flex h-36 w-full items-end justify-center">
                <div
                  title={`${point.label}: ${point.revenue.toLocaleString("ko-KR")}원 (${point.orderCount}건)`}
                  className={`w-full max-w-[44px] rounded-t-md transition ${
                    point.revenue > 0 ? "bg-(--brand)" : "bg-(--line)"
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span className="text-[11px] text-(--sub)">{point.label}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function CategoryAndServicePanels({
  metrics,
  reviewSummary,
}: {
  metrics: SellerPerformanceMetrics;
  reviewSummary: SellerReviewsResponse["summary"] | null;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="카테고리별 매출 비중 (상품 금액 기준)">
        {metrics.categoryShares.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-xs text-(--sub)">
            선택 기간에 집계된 주문 데이터가 없어요.
          </p>
        ) : (
          <ul className="grid gap-3">
            {metrics.categoryShares.map((item) => (
              <li key={item.categoryLabel} className="grid gap-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-foreground">{item.categoryLabel}</span>
                  <span className="font-bold text-(--brand)">
                    {item.revenue.toLocaleString("ko-KR")}원 ({item.sharePercent}%)
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-(--field)">
                  <div
                    className="h-full rounded-full bg-(--brand)"
                    style={{ width: `${Math.max(4, item.sharePercent)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="고객 응대 · 리뷰 품질">
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-(--line) bg-(--field) p-3.5">
            <span className="font-bold text-(--sub)">자동 답변율</span>
            <p className="mt-1.5 text-xl font-extrabold text-(--brand)">{metrics.autoReplyRate}%</p>
          </div>
          <div className="rounded-xl border border-(--line) bg-(--field) p-3.5">
            <span className="font-bold text-(--sub)">치수 이슈 비중</span>
            <p className="mt-1.5 text-xl font-extrabold text-warn">{metrics.fitIssueRate}%</p>
          </div>
          <div className="rounded-xl border border-(--line) bg-(--field) p-3.5">
            <span className="font-bold text-(--sub)">전체 리뷰 수</span>
            <p className="mt-1.5 text-xl font-extrabold text-foreground">
              {reviewSummary?.totalCount ?? 0}건
            </p>
          </div>
          <div className="rounded-xl border border-(--line) bg-(--field) p-3.5">
            <span className="font-bold text-(--sub)">미답변 리뷰</span>
            <p className="mt-1.5 text-xl font-extrabold text-(--danger)">
              {reviewSummary?.unansweredCount ?? 0}건
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function TopProductsCard({ metrics }: { metrics: SellerPerformanceMetrics }) {
  return (
    <Card title="상품별 판매 상위">
      {metrics.topProducts.length === 0 ? (
        <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-xs text-(--sub)">
          집계된 상품 판매 내역이 없어요.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-(--line) bg-(--field) text-(--sub)">
                <th className="px-3 py-2 font-bold">순위</th>
                <th className="px-3 py-2 font-bold">상품명</th>
                <th className="px-3 py-2 text-right font-bold">판매 수량</th>
                <th className="px-3 py-2 text-right font-bold">매출액</th>
                <th className="px-3 py-2 text-right font-bold">비중</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--line)">
              {metrics.topProducts.map((product, index) => (
                <tr key={product.name}>
                  <td className="px-3 py-3 font-extrabold text-(--brand)">{index + 1}</td>
                  <td className="px-3 py-3 font-bold text-foreground">{product.name}</td>
                  <td className="px-3 py-3 text-right">{product.quantity}개</td>
                  <td className="px-3 py-3 text-right font-bold text-foreground">
                    {product.revenue.toLocaleString("ko-KR")}원
                  </td>
                  <td className="px-3 py-3 text-right text-(--sub)">{product.sharePercent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function SellerAnalyticsPage() {
  const [period, setPeriod] = useState<AnalyticsPeriod>("all");
  const [dashboard, setDashboard] = useState<SellerDashboardData | null>(null);
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [reviewSummary, setReviewSummary] = useState<SellerReviewsResponse["summary"] | null>(null);
  const [qnaSummary, setQnaSummary] = useState<SellerQnaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchSellerDashboard(),
      fetchSellerOrders().catch(() => null),
      fetchSellerReviews().catch(() => null),
      fetchSellerQna().catch(() => null),
    ])
      .then(([dash, orderRes, reviewRes, qnaRes]) => {
        if (!active) return;
        setDashboard(dash);
        setOrders(orderRes?.orders ?? []);
        setReviewSummary(reviewRes?.summary ?? null);
        setQnaSummary(qnaRes?.summary ?? null);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "성과 데이터를 불러오지 못했어요.");
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const metrics = useMemo(
    () =>
      computeSellerPerformance({
        orders,
        products: dashboard?.products ?? [],
        reviewSummary,
        qnaSummary,
        period,
      }),
    [dashboard, orders, period, qnaSummary, reviewSummary],
  );

  const periodActions = (
    <div className="flex items-center gap-1 rounded-xl border border-(--line) bg-white p-1" role="group" aria-label="조회 기간 선택">
      {PERIOD_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={period === option.value}
          onClick={() => setPeriod(option.value)}
          className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            period === option.value ? "bg-(--brand) text-white" : "text-(--sub) hover:text-(--brand)"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  if (loading) {
    return (
      <SellerFrame {...SELLER_PAGE_META.analytics} activeHref="/seller/analytics" hideDefaultAction>
        <AnalyticsSkeletonBody />
      </SellerFrame>
    );
  }

  if (error || !dashboard) {
    return (
      <SellerFrame {...SELLER_PAGE_META.analytics} activeHref="/seller/analytics" hideDefaultAction>
        <section role="alert" className="rounded-2xl border border-(--line) bg-white p-6">
          <h2 className="text-base font-bold text-(--danger)">성과 데이터를 불러오지 못했어요</h2>
          <p className="mt-1 text-xs text-(--sub)">{error}</p>
        </section>
      </SellerFrame>
    );
  }

  return (
    <SellerFrame
      {...SELLER_PAGE_META.analytics}
      storeName={dashboard.store.storeName}
      badges={dashboard.badges}
      activeHref="/seller/analytics"
      actions={periodActions}
    >
      <AnalyticsKpiGrid metrics={metrics} />
      <DailySalesChart metrics={metrics} />
      <CategoryAndServicePanels metrics={metrics} reviewSummary={reviewSummary} />
      <TopProductsCard metrics={metrics} />
    </SellerFrame>
  );
}
