"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Card } from "@/components/Card";
import { computeSellerPerformance } from "../analyticsHelpers";
import { fetchSellerDashboard, fetchSellerOrders, fetchSellerQna, fetchSellerReviews } from "../api";
import { formatSellerCategoryPath } from "../categories";
import type {
  SellerDashboardData,
  SellerDashboardProduct,
  SellerOrder,
  SellerQnaSummary,
  SellerReviewsResponse,
  SellerSaleStatus,
} from "../types";
import { DashboardWidgets, TodayTodoBar } from "./DashboardWidgets";
import { PerformanceSummaryCard } from "./PerformanceSummaryCard";
import { SellerFrame } from "./SellerFrame";
import { DashboardSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";
import { getInspectionStatusBadgeProps, getSaleStatusBadgeProps, SellerStatusBadge } from "./SellerStatusBadge";

type SaleStatusFilter = "all" | SellerSaleStatus;

const SALE_FILTERS: { value: SaleStatusFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "on_sale", label: "판매 중" },
  { value: "pending_review", label: "등록 대기" },
  { value: "sold_out", label: "품절" },
];

function DashboardSkeleton() {
  return (
    <SellerFrame {...SELLER_PAGE_META.dashboard}>
      <DashboardSkeletonBody />
    </SellerFrame>
  );
}

function DashboardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <SellerFrame {...SELLER_PAGE_META.dashboard}>
      <section role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
        <h2 className="text-lg font-bold text-(--danger)">대시보드를 불러오지 못했어요</h2>
        <p className="text-sm text-(--sub)">{message}</p>
        <button type="button" onClick={onRetry} className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-hover">
          다시 시도
        </button>
      </section>
    </SellerFrame>
  );
}

function ProductTableRow({ product }: { product: SellerDashboardProduct }) {
  const saleBadge = getSaleStatusBadgeProps(product.saleStatus);
  const infoBadge = getInspectionStatusBadgeProps(product.inspectionStatus, product.pendingCellCount);

  return (
    <tr className="align-middle">
      <td className="py-3 pr-3">
        <div className="flex items-center gap-3">
          <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
            <AssetImage src={product.imageUrl} alt={product.name} width={48} height={48} className="size-full object-cover" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-(--sub)">
              {product.brand} · {formatSellerCategoryPath(product.category, product.categoryDetail)}
            </p>
            <p className="truncate font-bold text-foreground">{product.name}</p>
          </div>
        </div>
      </td>
      <td className="px-3 py-3 font-bold whitespace-nowrap">{product.price.toLocaleString("ko-KR")}원</td>
      <td className="px-3 py-3 whitespace-nowrap text-(--sub)">{product.stock.toLocaleString("ko-KR")}개</td>
      <td className="px-3 py-3 whitespace-nowrap">
        <SellerStatusBadge tone={saleBadge.tone} label={saleBadge.label} />
      </td>
      <td className="px-3 py-3 whitespace-nowrap">
        <SellerStatusBadge tone={infoBadge.tone} label={infoBadge.label} />
      </td>
      <td className="py-3 pl-3 text-right whitespace-nowrap">
        <div className="inline-flex items-center gap-1.5">
          <Link href={`/seller/products/new?productId=${encodeURIComponent(product.productId)}`} className="rounded-lg border border-(--line) bg-white px-2.5 py-1 text-xs font-bold text-(--brand) hover:bg-(--field)">
            수정
          </Link>
          <Link href="/seller/inspections" className="rounded-lg bg-(--chip) px-2.5 py-1 text-xs font-bold text-(--brand) hover:bg-brand-soft">
            확인
          </Link>
        </div>
      </td>
    </tr>
  );
}

function ProductTableCard({ products }: { products: SellerDashboardProduct[] }) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SaleStatusFilter>("all");

  const filteredProducts = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return products.filter((product) => {
      if (statusFilter !== "all" && product.saleStatus !== statusFilter) return false;
      if (!normalized) return true;
      return (
        product.name.toLowerCase().includes(normalized) ||
        product.brand.toLowerCase().includes(normalized) ||
        formatSellerCategoryPath(product.category, product.categoryDetail).toLowerCase().includes(normalized)
      );
    });
  }, [products, query, statusFilter]);

  return (
    <div id="products" className="scroll-mt-20">
      <Card title={`등록 상품 목록 (${filteredProducts.length})`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="판매 상태 필터">
            {SALE_FILTERS.map((filter) => {
              const active = statusFilter === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(filter.value)}
                  className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    active ? "bg-(--brand) text-white" : "bg-(--field) text-(--sub) hover:bg-(--chip) hover:text-(--brand)"
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="등록 상품 검색"
            placeholder="상품명·브랜드·카테고리 검색"
            className="h-9 w-full rounded-lg border border-(--line) bg-(--field) px-3 text-sm outline-none focus:border-(--brand) sm:w-64"
          />
        </div>

        {filteredProducts.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-sm text-(--sub)">
            조건에 맞는 등록 상품이 없어요.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-(--line) bg-(--field) text-xs text-(--sub)">
                  <th className="px-3 py-2.5 font-bold">상품</th>
                  <th className="px-3 py-2.5 font-bold">판매가</th>
                  <th className="px-3 py-2.5 font-bold">재고</th>
                  <th className="px-3 py-2.5 font-bold">판매 상태</th>
                  <th className="px-3 py-2.5 font-bold">정보 확인</th>
                  <th className="px-3 py-2.5 text-right font-bold">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {filteredProducts.map((product) => (
                  <ProductTableRow key={product.productId} product={product} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function SellerDashboard() {
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [reviewSummary, setReviewSummary] = useState<SellerReviewsResponse["summary"] | null>(null);
  const [qnaSummary, setQnaSummary] = useState<SellerQnaSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchSellerDashboard(),
      fetchSellerOrders().catch(() => null),
      fetchSellerReviews().catch(() => null),
      fetchSellerQna().catch(() => null),
    ])
      .then(([nextData, nextOrders, nextReviews, nextQna]) => {
        if (!active) return;
        setData(nextData);
        setOrders(nextOrders?.orders ?? []);
        setReviewSummary(nextReviews?.summary ?? null);
        setQnaSummary(nextQna?.summary ?? null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "판매자센터 데이터를 불러오지 못했어요.");
      });
    return () => { active = false; };
  }, [reloadKey]);

  const metrics = useMemo(
    () =>
      computeSellerPerformance({
        orders,
        products: data?.products ?? [],
        reviewSummary,
        qnaSummary,
        period: "all",
      }),
    [data, orders, qnaSummary, reviewSummary],
  );

  if (error && !data) {
    return <DashboardError message={error} onRetry={() => { setError(null); setReloadKey((prev) => prev + 1); }} />;
  }

  if (!data) return <DashboardSkeleton />;

  return (
    <SellerFrame
      {...SELLER_PAGE_META.dashboard}
      storeName={data.store.storeName}
      badges={data.badges}
    >
      <TodayTodoBar kpis={data.kpis} orders={orders} />
      <PerformanceSummaryCard metrics={metrics} />
      <DashboardWidgets orders={orders} requests={data.urgentRequests} />
      <ProductTableCard products={data.products} />
    </SellerFrame>
  );
}