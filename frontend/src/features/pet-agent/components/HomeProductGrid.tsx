import { CARD_AREA, CARD_GRID } from "../closetLayout";
import type { CatalogProduct } from "../types";
import { HomeProductCard } from "./ProductCard";

interface HomeProductGridProps {
  products: CatalogProduct[];
  emptyText: string;
  onAction: (product: CatalogProduct) => void;
}

/** 추천 상품과 내 옷장이 함께 쓰는 카드 배치 */
export function HomeProductGrid({ products, emptyText, onAction }: HomeProductGridProps) {
  return (
    <div className={CARD_AREA}>
      {products.length > 0 ? (
        <div className={CARD_GRID}>
          {products.map((product) => (
            <HomeProductCard key={product.productId} product={product} onAction={() => onAction(product)} />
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
