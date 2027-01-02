"use client";

import Link from "next/link";
import { useState } from "react";
import { useSellerDashboard } from "../../hooks/useSellerDashboard";
import { filterProducts, toStatusFilter, type SaleStatusFilter } from "../../productList";
import type { SellerDashboardProduct } from "../../types";
import { DashboardError } from "../DashboardError";
import { Chip, primaryButton } from "../place/fields";
import { SellerFrame } from "../SellerFrame";
import { DashboardSkeletonBody } from "../SellerSkeletons";
import { ProductCard } from "./ProductCard";

const SALE_FILTERS: { value: SaleStatusFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "on_sale", label: "판매 중" },
  { value: "sold_out", label: "품절" },
  { value: "pending_review", label: "등록 대기" },
];

function ProductList({ products, initialStatus, onChanged }: { products: SellerDashboardProduct[]; initialStatus: unknown; onChanged: () => void }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(() => toStatusFilter(initialStatus));
  // 품절만 보며 재고를 채우는 동안, 판매 중으로 바뀐 상품이 적던 내용과 함께 사라지지 않게 남겨 둔다
  const [keptIds, setKeptIds] = useState<string[]>([]);
  const matched = new Set(filterProducts(products, status, query).map(({ productId }) => productId));
  const shown = products.filter(({ productId }) => matched.has(productId) || keptIds.includes(productId));

  function keepShown() {
    setKeptIds(shown.map(({ productId }) => productId));
    onChanged();
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="판매 상태 필터">
          {SALE_FILTERS.map(({ value, label }) => (
            <Chip key={value} isOn={status === value} onClick={() => { setStatus(value); setKeptIds([]); }}>{label} {filterProducts(products, value, "").length}</Chip>
          ))}
        </div>
        <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setKeptIds([]); }} aria-label="등록 상품 검색" placeholder="상품명·브랜드·카테고리 검색"
          className="h-10 w-full rounded-lg border border-(--line) bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-(--brand) sm:w-64" />
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-(--line) bg-white px-4 py-10 text-center text-sm text-(--sub)">
          {products.length === 0 ? "아직 등록한 상품이 없어요." : "조건에 맞는 상품이 없어요."}
        </p>
      ) : (
        <ul className="grid gap-3">{shown.map((product) => <ProductCard key={product.productId} product={product} onChanged={keepShown} />)}</ul>
      )}
    </>
  );
}

/** 등록한 상품의 재고를 고치고, 품절로 두거나 다시 파는 화면 */
export function ProductListPage({ initialStatus }: { initialStatus: unknown }) {
  const { data, error, reload } = useSellerDashboard();
  return (
    <SellerFrame title="상품 목록" subtitle="재고를 고치고 품절과 판매를 바꿔요." storeName={data?.store.storeName} badges={data?.badges} activeHref="/seller/products"
      actions={<Link href="/seller/products/new" className={primaryButton}>상품 등록</Link>}>
      {data ? <ProductList products={data.products} initialStatus={initialStatus} onChanged={reload} />
        : error ? <DashboardError title="상품 목록을 불러오지 못했어요" error={error} onRetry={reload} />
        : <DashboardSkeletonBody />}
    </SellerFrame>
  );
}
