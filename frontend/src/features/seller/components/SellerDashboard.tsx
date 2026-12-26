"use client";

import { useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Card } from "@/components/Card";
import { fetchSellerDashboard } from "../api";
import { formatSellerCategoryPath } from "../categories";
import { humanizeSellerText } from "../formatters";
import type {
  SellerDashboardData,
  SellerDashboardKpis,
  SellerDashboardProduct,
  SellerSaleStatus,
  SellerUrgentRequest,
} from "../types";
import { SellerFrame } from "./SellerFrame";
import { DashboardSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";
import {
  getInspectionStatusBadgeProps,
  getSaleStatusBadgeProps,
  SellerStatusBadge,
} from "./SellerStatusBadge";

type SaleStatusFilter = "all" | SellerSaleStatus;

const SALE_FILTERS: { value: SaleStatusFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "on_sale", label: "판매 중" },
  { value: "pending_review", label: "등록 대기" },
  { value: "sold_out", label: "품절" },
];

function KpiTiles({ kpis }: { kpis: SellerDashboardKpis }) {
  const tiles = [
    { label: "신규 주문", count: kpis.todayNewOrders, tone: "text-(--brand)" },
    { label: "발송 대기", count: kpis.preparingOrders, tone: "text-foreground" },
    { label: "미답변 Q&A", count: kpis.unansweredQna, tone: "text-(--danger)" },
    { label: "수정 제안", count: kpis.pendingInspections, tone: "text-warn" },
  ];

  return (
    <section className="rounded-2xl border border-(--line) bg-white p-5">
      <h2 className="mb-3 text-base font-bold text-foreground">스토어 현황 요약</h2>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="flex flex-col justify-between gap-2 rounded-xl border border-(--line) bg-(--field) px-3.5 py-3"
          >
            <span className="text-xs font-semibold text-(--sub)">{tile.label}</span>
            <strong className={`text-xl font-extrabold ${tile.count > 0 ? tile.tone : "text-foreground"}`}>
              {tile.count}
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function UrgentRequestsCard({ requests }: { requests: SellerUrgentRequest[] }) {
  return (
    <Card title={`확인 필요한 항목 (${requests.length})`}>
      {requests.length === 0 ? (
        <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-xs text-(--sub)">
          지금 확인이 필요한 항목이 없어요.
        </p>
      ) : (
        <ul className="divide-y divide-(--line)">
          {requests.slice(0, 5).map((request) => (
            <li key={request.requestId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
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
            </li>
          ))}
        </ul>
      )}
    </Card>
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
        formatSellerCategoryPath(product.category, product.categoryDetail)
          .toLowerCase()
          .includes(normalized)
      );
    });
  }, [products, query, statusFilter]);

  return (
    <div id="products" className="scroll-mt-20">
      <Card title={`등록 상품 목록 (${filteredProducts.length})`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="판매 상태 필터">
            {SALE_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={statusFilter === filter.value}
                onClick={() => setStatusFilter(filter.value)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  statusFilter === filter.value
                    ? "bg-(--brand) text-white"
                    : "bg-(--field) text-(--sub) hover:bg-(--chip) hover:text-(--brand)"
                }`}
              >
                {filter.label}
              </button>
            ))}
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
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-(--line) bg-(--field) text-xs text-(--sub)">
                  <th className="px-3 py-2.5 font-bold">상품</th>
                  <th className="px-3 py-2.5 font-bold">판매가</th>
                  <th className="px-3 py-2.5 font-bold">재고</th>
                  <th className="px-3 py-2.5 font-bold">판매 상태</th>
                  <th className="px-3 py-2.5 font-bold">정보 확인</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {filteredProducts.map((product) => {
                  const saleBadge = getSaleStatusBadgeProps(product.saleStatus);
                  const infoBadge = getInspectionStatusBadgeProps(
                    product.inspectionStatus,
                    product.pendingCellCount,
                  );
                  return (
                    <tr key={product.productId} className="align-middle">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-3">
                          <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
                            <AssetImage
                              src={product.imageUrl}
                              alt={product.name}
                              width={48}
                              height={48}
                              className="size-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-(--sub)">
                              {product.brand} ·{" "}
                              {formatSellerCategoryPath(product.category, product.categoryDetail)}
                            </p>
                            <p className="truncate font-bold text-foreground">{product.name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 font-bold whitespace-nowrap">
                        {product.price.toLocaleString("ko-KR")}원
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-(--sub)">
                        {product.stock.toLocaleString("ko-KR")}개
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <SellerStatusBadge tone={saleBadge.tone} label={saleBadge.label} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <SellerStatusBadge tone={infoBadge.tone} label={infoBadge.label} />
                      </td>
                    </tr>
                  );
                })}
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
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetchSellerDashboard()
      .then((nextData) => {
        if (!active) return;
        setData(nextData);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "판매자센터 데이터를 불러오지 못했어요.");
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error && !data) {
    return (
      <SellerFrame {...SELLER_PAGE_META.dashboard} activeHref="/seller">
        <section role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
          <h2 className="text-lg font-bold text-(--danger)">대시보드를 불러오지 못했어요</h2>
          <p className="text-sm text-(--sub)">{error}</p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setReloadKey((prev) => prev + 1);
            }}
            className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-hover"
          >
            다시 시도
          </button>
        </section>
      </SellerFrame>
    );
  }

  if (!data) {
    return (
      <SellerFrame {...SELLER_PAGE_META.dashboard} activeHref="/seller">
        <DashboardSkeletonBody />
      </SellerFrame>
    );
  }

  return (
    <SellerFrame
      {...SELLER_PAGE_META.dashboard}
      storeName={data.store.storeName}
      badges={data.badges}
      activeHref="/seller"
    >
      <KpiTiles kpis={data.kpis} />
      <UrgentRequestsCard requests={data.urgentRequests} />
      <ProductTableCard products={data.products} />
    </SellerFrame>
  );
}
