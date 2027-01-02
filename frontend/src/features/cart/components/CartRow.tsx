import { ColorSizePicker } from "@/components/ColorSizePicker";
import { hasSaleColors } from "@/entities/product/wornOption";
import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { useCartDialog } from "@/components/CartDialog";
import { TrashIcon } from "@/components/icons";
import { RoundCheckbox } from "@/components/RoundCheckbox";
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

const STEP = "size-11 rounded-full text-lg text-brand enabled:hover:bg-brand/15 disabled:opacity-30";

export function CartRow({ product, line, lines, amount, dispatch, onRemove }: RowProps) {
  const current = product.options.find(o => o.optionId === line.optionId);
  const label = `${product.name} ${line.option}`;
  const { navigateFromCart } = useCartDialog();
  const href = `/products/${line.productId}`;

  return (
    <li className={`relative grid grid-cols-[84px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-3 rounded-[26px] p-3 transition sm:grid-cols-[124px_minmax(0,1fr)] sm:gap-x-[18px] sm:p-4 ${line.selected === false ? "bg-white/40" : "bg-white/75"}`}>
      <Link href={href} onNavigate={event => {
                event.preventDefault();
                navigateFromCart(href);
              }} aria-label={product.name} className="relative aspect-square overflow-hidden rounded-[18px] bg-white sm:row-span-2">
        <AssetImage src={product.imageUrl} alt=""
          className={`absolute inset-0 size-full ${product.imageFit === "contain" ? "object-contain" : "object-cover"}`} />
      </Link>
      <div className="min-w-0 pt-1">
        <Link href={href} onNavigate={event => {
              event.preventDefault();
              navigateFromCart(href);
            }} className="block pr-10 text-[17px] leading-[1.35] font-bold hover:underline">{product.name}</Link>
        <p className="mt-0.5 pr-10 text-sm text-foreground-muted">{product.description}</p>
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-x-1 gap-y-2.5 self-end sm:col-span-1 sm:col-start-2">
        {hasSaleColors(product) ? (
          <div className="w-full"><ColorSizePicker item={product} choice={line.optionId} lines={lines} quantity={line.quantity}
            onSelect={(optionId, option) => dispatch({ type: "change", line, optionId, option })} /></div>
        ) : (
          <div role="group" aria-label={`${label} 옵션`} className="flex flex-wrap gap-1.5 max-sm:w-full sm:mr-1.5">
            {product.options.map(option => (
              <button key={option.optionId} type="button" disabled={option.stock < line.quantity} aria-pressed={option.optionId === line.optionId}
                onClick={() => dispatch({ type: "change", line, option: option.name, optionId: option.optionId })}
                className="min-h-11 min-w-11 rounded-full bg-brand/10 px-3 text-sm font-bold text-brand enabled:hover:bg-brand/15 disabled:opacity-50 aria-pressed:bg-brand aria-pressed:text-white aria-pressed:enabled:hover:bg-brand">
                {option.name}{option.stock ? "" : " · 품절"}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center rounded-full bg-brand/10 text-[15px] font-bold">
          <button type="button" className={STEP}
            disabled={line.quantity === 1} aria-label={`${label} 수량 줄이기`}
            onClick={() => dispatch({ type: "quantity", line, delta: -1 })}>−</button>
          <span className="min-w-5 text-center tabular-nums">{line.quantity}</span>
          <button type="button" className={STEP}
            disabled={line.quantity >= (current?.stock ?? 0)} aria-label={`${label} 수량 늘리기`}
            onClick={() => dispatch({ type: "quantity", line, delta: 1 })}>+</button>
        </div>
        <button type="button" aria-label={`${label} 삭제`} title="삭제" aria-haspopup="dialog" onClick={onRemove}
          className="grid size-11 place-items-center rounded-full text-foreground-muted hover:bg-brand/10">
          <TrashIcon className="size-5" />
        </button>
        <strong className="ml-auto text-lg font-bold tracking-[-0.02em] tabular-nums">{won(amount)}</strong>
      </div>
      <label className="absolute top-1 right-1 grid size-12 cursor-pointer place-items-center">
        <RoundCheckbox aria-label={`${label} 선택`} checked={line.selected !== false}
          onChange={event => dispatch({ type: "select", line, selected: event.target.checked })} />
      </label>
    </li>
  );
}
