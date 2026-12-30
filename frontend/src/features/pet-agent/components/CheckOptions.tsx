import { won } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { plainName } from "@/entities/product/wornOption";

interface SizeButton { name: string; status: string; pressed: boolean; choose: () => void }

/** 추천 사이즈가 없는 상품은 담을 옵션을 직접 고른다. 색상별로 파는 상품은 색상을 가격 옆에서 고르고 여기서는 사이즈만 고른다. */
export function CheckOptions({ product, sizes, choice, onSelect }: {
  product: PurchaseProduct; sizes?: SizeButton[]; choice?: string; onSelect: (optionId: string) => void;
}) {
  if (product.soldOut || product.options.length < 2) return null;
  const buttons: SizeButton[] = sizes ?? product.options.map(({ optionId, name, stock, extraPrice }) => ({
    name: extraPrice > 0 ? `${plainName(name)} +${won(extraPrice)}` : plainName(name), status: stock ? "" : "품절",
    pressed: optionId === choice, choose: () => onSelect(optionId),
  }));
  return (
    <div role="group" aria-label={`${product.name} ${sizes ? "사이즈" : product.option}`} className="flex flex-wrap gap-1.5">
      {buttons.map(({ name, status, pressed, choose }, index) => (
        <button key={index} type="button" disabled={!!status && !pressed} aria-pressed={pressed} onClick={choose}
          className="min-h-11 min-w-11 rounded-full bg-brand/10 px-3 text-sm font-bold text-brand enabled:hover:bg-brand/15 disabled:opacity-50 aria-pressed:bg-brand aria-pressed:text-white aria-pressed:enabled:hover:bg-brand">
          {name}{status && ` · ${status}`}
        </button>
      ))}
    </div>
  );
}
