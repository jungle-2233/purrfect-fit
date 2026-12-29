import { ColorSizePicker } from "@/components/ColorSizePicker";
import { hasSaleColors } from "@/entities/product/wornOption";
import Image from "next/image";
import Link from "next/link";
import { useCartDialog } from "@/components/CartDialog";
import type { CartAction, CartLine } from "@/entities/cart/types";
import { won } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";

interface RowProps {
  product: PurchaseProduct;
  line: CartLine;
  lines: CartLine[];
  amount: number;
  onRemove: () => void;
  dispatch: (action: CartAction) => void;
}

export function CartRow({ product, line, lines, amount, dispatch, onRemove }: RowProps) {
  const current = product.options.find(o => o.optionId === line.optionId);
  const label = `${product.name} ${line.option}`;
  const { navigateFromCart } = useCartDialog();
  const href = `/products/${line.productId}`;

  return (
    <li className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-2xl border border-surface-border p-3 sm:grid-cols-[116px_minmax(0,1fr)] sm:gap-x-5 sm:p-[15px]">
      <label className="col-span-2 flex w-fit cursor-pointer items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-brand" aria-label={`${label} 선택`}
          checked={line.selected !== false}
          onChange={event => dispatch({ type: "select", line, selected: event.target.checked })} />
        {line.option}
        {line.selected === false && (
          <span className="text-xs text-foreground-muted">주문하려면 선택해 주세요.</span>
        )}
      </label>
      <Link href={href} onNavigate={event => {
                event.preventDefault();
                navigateFromCart(href);
              }} aria-label={product.name} className="relative aspect-square overflow-hidden rounded-xl border border-surface-border sm:row-span-2">
        <Image unoptimized fill sizes="116px" src={product.imageUrl} alt=""
          className={product.imageFit === "contain" ? "object-contain" : "object-cover"} />
      </Link>
      <div>
        <div className="flex items-start justify-between gap-2">
          <Link href={href} onNavigate={event => {
                event.preventDefault();
                navigateFromCart(href);
              }} className="font-bold leading-6 hover:underline">{product.name}</Link>
          <button type="button" aria-label={`${label} 삭제`} aria-haspopup="dialog"
            onClick={onRemove}
            className="shrink-0 rounded-full border border-surface-border bg-surface px-3.5 py-1 text-xs hover:bg-surface-muted">
            삭제
          </button>
        </div>
        <p className="mt-0.5 text-xs text-foreground-muted">{product.description}</p>
        {hasSaleColors(product) ? (
          <div className="mt-3"><ColorSizePicker item={product} choice={line.optionId} lines={lines} quantity={line.quantity}
            onSelect={(optionId, option) => dispatch({ type: "change", line, optionId, option })} /></div>
        ) : (
          <div role="group" aria-label={`${label} 옵션`} className="mt-2 flex flex-wrap gap-2">
            {product.options.map(option => (
              <button key={option.optionId} type="button" disabled={option.stock < line.quantity} aria-pressed={option.optionId === line.optionId}
                onClick={() => dispatch({ type: "change", line, option: option.name, optionId: option.optionId })}
                className="min-w-11 rounded-full border border-surface-border px-3.5 py-1.5 text-xs font-bold hover:bg-surface aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white">
                {option.name}{option.stock ? "" : " · 품절"}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="col-span-2 flex items-center justify-between sm:col-span-1 sm:col-start-2">
        <div className="flex items-center rounded-full border border-surface-border text-sm font-bold">
          <button type="button" className="size-8 rounded-full enabled:hover:bg-surface-muted disabled:opacity-30"
            disabled={line.quantity === 1} aria-label={`${label} 수량 줄이기`}
            onClick={() => dispatch({ type: "quantity", line, delta: -1 })}>−</button>
          <span className="min-w-10 px-1 text-center">{line.quantity}</span>
          <button type="button" className="size-8 rounded-full enabled:hover:bg-surface-muted disabled:opacity-30"
            disabled={line.quantity >= (current?.stock ?? 0)} aria-label={`${label} 수량 늘리기`}
            onClick={() => dispatch({ type: "quantity", line, delta: 1 })}>+</button>
        </div>
        <strong className="text-xl font-black">{won(amount)}</strong>
      </div>
    </li>
  );
}
