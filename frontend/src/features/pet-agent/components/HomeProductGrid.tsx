import type { CatalogProduct } from "../types";
import { ClosetInside, ClosetShelf } from "./ClosetFrame";
import { ClosetHanger } from "./ClosetHanger";
import { HomeProductCard } from "./ProductCard";

// 옷걸이는 첫 줄 카드에만 건다. 한 줄에 놓이는 카드가 1개 → 2개(sm) → 3개(lg)로 늘어난다.
const FIRST_ROW_HANGER = ["", "hidden sm:block", "hidden lg:block"];

interface HomeProductGridProps {
  products: CatalogProduct[];
  /** 켜면 카드 뒤에 옷장을 그린다. 봉·옷걸이·선반 자리는 꺼도 비워 두어 카드가 움직이지 않는다. */
  inCloset: boolean;
  emptyText: string;
  onAction: (product: CatalogProduct) => void;
}

/** 추천 상품과 내 옷장이 함께 쓰는 카드 배치 */
export function HomeProductGrid({ products, inCloset, emptyText, onAction }: HomeProductGridProps) {
  return (
    <div className="relative min-h-full overflow-clip px-[10px] pt-[28px]">
      {inCloset && <ClosetInside />}
      {products.length > 0 ? (
        <div className="relative grid gap-x-[18px] gap-y-[10px] sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product, index) => (
            <div key={product.productId} className="relative grid pb-[12px]">
              {inCloset && <ClosetShelf />}
              <HomeProductCard product={product} onAction={() => onAction(product)} />
              {inCloset && index < FIRST_ROW_HANGER.length && (
                <ClosetHanger className={FIRST_ROW_HANGER[index]} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="relative py-24 text-center text-[14px] font-bold text-foreground">
          {emptyText}
        </p>
      )}
    </div>
  );
}
