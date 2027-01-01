import type { PurchaseProduct } from "@/entities/product/api";
import type { ShoppingProduct } from "../types";
import { BagTotal } from "./BagTotal";

interface BagFooterProps {
  chosen: ShoppingProduct[];
  /** 고른 상품 중 지금 담을 수 있는 것 */
  addable: ShoppingProduct[];
  /** 상세 조회에 실패한 상품 */
  failed: ShoppingProduct[];
  options: ReadonlyMap<string, string>;
  previewOnly: boolean;
  /** 고른 상품 중 상세를 받은 것 */
  picked: PurchaseProduct[];
  prompt: string;
  disabled: boolean;
  isAdding: boolean;
  problem: string | null | undefined;
  onRetry: () => void;
  onAdd: () => void;
}

/** 고른 상품의 합계와 담기 버튼 */
export function BagFooter({ chosen, addable, failed, options, previewOnly, picked, prompt, disabled, isAdding, problem, onRetry, onAdd }: BagFooterProps) {
  return (
    <div className={`shrink-0 space-y-2 rounded-[22px] bg-white/60 p-3 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-2 max-lg:space-y-0 max-lg:p-2 max-lg:group-has-[form_input:focus]/flow:hidden ${chosen.length ? "" : "max-lg:hidden"}`}>
      <BagTotal chosen={addable} options={options} picked={picked} />
      {previewOnly && <p className="text-sm max-lg:basis-full">사이즈만 판매하는 상품의 색상은 입혀보기 전용이에요.</p>}
      {failed.length > 0 && <div role="alert" className="text-sm text-danger max-lg:basis-full">
        상품 정보를 불러오지 못했어요: {failed.map(({ name }) => name).join(", ")}
        <button type="button" onClick={onRetry} className="ml-2 font-bold underline">다시 불러오기</button>
      </div>}
      <button
        type="button"
        disabled={disabled}
        aria-busy={isAdding}
        onClick={onAdd}
        className="h-11 w-full rounded-full bg-brand text-[14px] max-lg:w-auto max-lg:min-w-[176px] max-lg:flex-1 font-bold text-white transition enabled:hover:bg-brand-hover disabled:bg-white/60 disabled:text-foreground-muted"
      >
        {prompt || (addable.length ? `${addable.length}개 장바구니에 담기` : failed.length ? "옵션 확인 실패" : "담을 상품을 골라 주세요")}
      </button>
      {problem && <p role="alert" className="px-1 text-[13px] text-danger max-lg:basis-full">{problem}</p>}
    </div>
  );
}
