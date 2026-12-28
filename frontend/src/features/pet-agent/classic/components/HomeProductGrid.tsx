import { CARD_AREA, CARD_GRID, CARD_PHOTO } from "../closetLayout";
import type { HomeProduct } from "../../types";
import { HomeProductCard } from "./ProductCard";

interface HomeProductGridProps {
  products: HomeProduct[] | "loading";
  emptyText: string;
  /** 강아지에게 입혀 둔 상품 */
  wornProductId: string | null;
  onAction: (product: HomeProduct) => void;
}

/** 추천 상품과 내 옷장이 함께 쓰는 카드 배치 */
export function HomeProductGrid({ products, emptyText, wornProductId, onAction }: HomeProductGridProps) {
  if (products === "loading") return <LoadingCards />;
  return (
    <div className={CARD_AREA}>
      {products.length > 0 ? (
        <div className={CARD_GRID}>
          {products.map((product) => (
            <HomeProductCard
              key={product.productId}
              product={product}
              isWorn={product.productId === wornProductId}
              onAction={() => onAction(product)}
            />
          ))}
        </div>
      ) : (
        <p className="py-24 text-center text-[14px] font-bold text-foreground">
          {emptyText}
        </p>
      )}
    </div>
  );
}

function LoadingCards() {
  return (
    <div role="status" aria-label="추천 상품을 불러오는 중" className={CARD_AREA}>
      <div className={`${CARD_GRID} motion-safe:animate-pulse`}>
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="min-h-(--card-height) rounded-[20px] border border-surface-border bg-[#fdfaf7] p-[11px] max-sm:p-[8px]">
            <div className={`rounded-[14px] bg-surface-muted ${CARD_PHOTO}`} />
            <div className="mt-3 h-4 w-4/5 rounded-full bg-surface-muted" />
            <div className="mt-3 h-3 w-2/5 rounded-full bg-surface-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
