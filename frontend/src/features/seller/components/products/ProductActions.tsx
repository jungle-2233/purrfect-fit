"use client";

import Link from "next/link";
import { ErrorText } from "@/components/Card";
import { sizeCheckPath } from "../../productList";
import { changeSaleStatus } from "../../productsApi";
import type { SellerDashboardProduct } from "../../types";
import { useSave } from "../place/useSave";

const SIZE_LABELS = { reading: "사이즈 읽는 중", needs_check: "사이즈 확인", by_hand: "사이즈 적기" };
const ACTION = "inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-(--line) px-2.5 text-xs font-bold whitespace-nowrap text-(--brand) hover:bg-(--field) disabled:cursor-default disabled:opacity-50";

/** 상품 목록 한 줄에서 판매자가 이어서 할 일 */
export function ProductActions({ product, onChanged }: { product: SellerDashboardProduct; onChanged: () => void }) {
  const { productId, name, sizeStatus, saleStatus, stock } = product;
  const { isSaving, error, save } = useSave();
  // 재고가 0이면 다시 팔 수 없어서, 버튼 대신 재고를 채우게 둔다
  const next = saleStatus === "on_sale" ? "sold_out" : saleStatus === "pending_review" || stock > 0 ? "on_sale" : null;
  const label = saleStatus === "on_sale" ? "품절 처리" : saleStatus === "sold_out" ? "다시 판매" : "판매 시작";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {sizeStatus && sizeStatus !== "saved" && (
        <Link href={sizeCheckPath(productId)} aria-label={`${name} ${SIZE_LABELS[sizeStatus]}`} className={ACTION}>
          {SIZE_LABELS[sizeStatus]}
        </Link>
      )}
      {next && (
        <button type="button" disabled={isSaving} aria-label={`${name} ${label}`} className={ACTION}
          onClick={() => save(async () => { await changeSaleStatus(productId, next); onChanged(); })}>
          {label}
        </button>
      )}
      <ErrorText id={`product-${productId}-error`}>{error}</ErrorText>
    </div>
  );
}
