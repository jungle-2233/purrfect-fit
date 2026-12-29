import { AssetImage } from "@/components/AssetImage";
import { ColorSizePicker } from "@/components/ColorSizePicker";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import type { CartAction, CartLine } from "@/entities/cart/types";
import type { PurchaseProduct } from "@/entities/product/api";
import { replacementOptions } from "@/entities/product/wornOption";

const BUTTON = "min-h-11 rounded-full bg-surface-muted px-[18px] text-sm font-bold text-brand hover:bg-brand-soft";

/** 품절되거나 옵션이 바뀌어 지금 그대로는 살 수 없는 상품 */
export function UnavailableRow({ product, line, lines, dispatch, onRemove }: {
  product?: PurchaseProduct;
  line: CartLine;
  lines: CartLine[];
  dispatch: (action: CartAction) => void;
  onRemove: () => void;
}) {
  const replacements = product ? replacementOptions(product, line) : [];
  const stock = product?.soldOut ? 0 : product?.options.find(o => o.optionId === line.optionId)?.stock;
  const isShort = !!stock && stock < line.quantity;
  const name = product?.name ?? "판매 중단 상품";

  return (
    <li className="relative flex flex-wrap items-center gap-x-[18px] gap-y-3 rounded-[26px] bg-white/55 p-3 sm:p-4">
      <AssetImage src={product?.imageUrl ?? ""} alt="" className="size-[72px] shrink-0 rounded-[18px] object-cover opacity-60" />
      <div className="min-w-0 flex-1 pr-10 sm:pr-0">
        <p className="font-bold text-foreground-muted">{name}</p>
        <p className="mt-0.5 text-sm text-foreground-muted">{line.option} · {line.quantity}개</p>
        <p className="mt-0.5 text-sm text-warn">
          {replacements.length ? "색상을 다시 골라 주세요" : isShort ? `재고가 ${stock}개 남았어요` : "지금은 살 수 없어요"}
        </p>
      </div>
      {product && replacements.length > 0 && (
        <fieldset className="w-full">
          <legend className="mb-2 text-sm">색상 옵션이 추가됐어요. 같은 사이즈에서 색상을 다시 선택해 주세요.</legend>
          <ColorSizePicker item={product} fixedSize={line.option} lines={lines} quantity={line.quantity}
            onSelect={(optionId, option) => dispatch({ type: "change", line, optionId, option })} />
        </fieldset>
      )}
      <div className="flex w-full justify-end gap-2 sm:mr-10 sm:ml-auto sm:w-auto">
        {(isShort || (replacements.length > 0 && line.quantity > 1)) && (
          <button type="button" className={BUTTON} onClick={() => dispatch({ type: "quantity", line, delta: -1 })}>수량 줄이기</button>
        )}
        <button type="button" aria-label={`${name} ${line.option} 삭제`} aria-haspopup="dialog" onClick={onRemove} className={BUTTON}>삭제</button>
      </div>
      <label className="absolute top-1 right-1 grid size-12 cursor-pointer place-items-center">
        <RoundCheckbox aria-label={`${name} ${line.option} 선택`} checked={line.selected !== false}
          onChange={event => dispatch({ type: "select", line, selected: event.target.checked })} />
      </label>
    </li>
  );
}
