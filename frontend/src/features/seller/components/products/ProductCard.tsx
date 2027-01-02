import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { formatSellerCategoryPath } from "../../categories";
import { needsSizeCheck, sizeCheckPath } from "../../productList";
import type { SellerDashboardProduct } from "../../types";
import { getInspectionStatusBadgeProps, getSaleStatusBadgeProps, SellerStatusBadge } from "../SellerStatusBadge";
import { ProductActions } from "./ProductActions";
import { StockRow } from "./StockRow";

const OPEN_OPTIONS = 5;

/** 상품 하나의 상태와 할 일, 옵션별 재고 */
export function ProductCard({ product, onChanged }: { product: SellerDashboardProduct; onChanged: () => void }) {
  const { productId, name, options, stock, inspectionStatus, pendingCellCount } = product;
  return (
    <li className="grid gap-3 rounded-2xl border border-(--line) bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="size-14 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
          <AssetImage src={product.imageUrl} alt="" width={56} height={56} className="size-full object-cover" />
        </div>
        <div className="grid min-w-0 flex-1 basis-48 gap-1">
          <p className="text-[11px] font-semibold text-(--sub)">{product.brand} · {formatSellerCategoryPath(product.categoryName, product.categoryDetail)}</p>
          <h2 className="font-bold break-words text-foreground">
            {needsSizeCheck(product) ? <Link href={sizeCheckPath(productId)} className="hover:underline">{name}</Link> : name}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <SellerStatusBadge {...getSaleStatusBadgeProps(product.saleStatus)} />
            {inspectionStatus === "needs_review" && <SellerStatusBadge {...getInspectionStatusBadgeProps(inspectionStatus, pendingCellCount)} />}
            <span className="text-sm font-bold">{product.price.toLocaleString("ko-KR")}원</span>
          </div>
        </div>
        <ProductActions product={product} onChanged={onChanged} />
      </div>
      <details open={options.length <= OPEN_OPTIONS}>
        <summary className="min-h-9 cursor-pointer py-2 text-xs font-bold text-(--sub)">옵션별 재고 (모두 {stock.toLocaleString("ko-KR")}개)</summary>
        <ul>{options.map((option) => <StockRow key={option.optionId} productId={productId} option={option} onChanged={onChanged} />)}</ul>
      </details>
    </li>
  );
}
