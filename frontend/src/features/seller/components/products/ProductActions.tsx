"use client";

import Link from "next/link";
import { ErrorText } from "@/components/Card";
import { startSelling } from "../../productsApi";
import type { SellerDashboardProduct } from "../../types";
import { useSave } from "../place/useSave";

const SIZE_LABELS = { reading: "사이즈 읽는 중", needs_check: "사이즈 확인", by_hand: "사이즈 적기" };
const ACTION = "inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-(--line) px-2.5 text-xs font-bold whitespace-nowrap text-(--brand) hover:bg-(--field) disabled:cursor-default disabled:opacity-50";

/** 상품 목록 한 줄에서 판매자가 이어서 할 일 */
export function ProductActions({ product, onChanged }: { product: SellerDashboardProduct; onChanged: () => void }) {
  const { productId, name, sizeStatus, saleStatus } = product;
  const { isSaving, error, save } = useSave();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {sizeStatus && sizeStatus !== "saved" && (
        <Link href={`/seller/products/${productId}/sizes`} aria-label={`${name} ${SIZE_LABELS[sizeStatus]}`} className={ACTION}>
          {SIZE_LABELS[sizeStatus]}
        </Link>
      )}
      {saleStatus === "pending_review" && (
        <button type="button" disabled={isSaving} aria-label={`${name} 판매 시작`} className={ACTION}
          onClick={() => save(async () => { await startSelling(productId); onChanged(); })}>
          판매 시작
        </button>
      )}
      <ErrorText id={`product-${productId}-error`}>{error}</ErrorText>
    </div>
  );
}
