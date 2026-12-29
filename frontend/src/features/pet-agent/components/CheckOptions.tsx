import { ColorSizePicker } from "@/components/ColorSizePicker";
import { won } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { hasSaleColors } from "@/entities/product/wornOption";

/** 추천 사이즈가 없는 상품은 담을 옵션을 직접 고른다. */
export function CheckOptions({ product, choice, onSelect }: {
  product: PurchaseProduct; choice?: string; onSelect: (optionId: string) => void;
}) {
  if (product.soldOut || product.options.length < 2) return null;
  if (hasSaleColors(product)) return <ColorSizePicker item={product} choice={choice} onSelect={onSelect} />;
  return (
    <div role="group" aria-label={`${product.name} ${product.option}`} className="flex flex-wrap gap-1.5">
      {product.options.map(({ optionId, name, stock, extraPrice }) => (
        <button key={optionId} type="button" disabled={!stock} aria-pressed={optionId === choice} onClick={() => onSelect(optionId)}
          className="min-h-11 min-w-11 rounded-full bg-brand/10 px-3 text-sm font-bold text-brand enabled:hover:bg-brand/15 disabled:opacity-50 aria-pressed:bg-brand aria-pressed:text-white aria-pressed:enabled:hover:bg-brand">
          {name}{extraPrice > 0 && ` +${won(extraPrice)}`}{!stock && " · 품절"}
        </button>
      ))}
    </div>
  );
}
