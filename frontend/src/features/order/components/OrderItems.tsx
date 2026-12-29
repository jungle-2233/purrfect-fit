import type { RefObject } from "react";
import { won } from "@/entities/cart/cart";
import type { useOrder } from "../hooks/useOrder";
import { ProductRow } from "./ProductRow";

type Props = Pick<ReturnType<typeof useOrder>, "rows" | "edit" | "revised" | "submitting" | "focus"> & {
  /** 바뀐 내용을 알리는 줄. 결제 전에 상품이 바뀌면 여기로 초점을 옮긴다. */
  notice: RefObject<HTMLDivElement | null>;
};

const pill = "min-h-11 rounded-full bg-surface-muted px-4 text-brand hover:bg-brand-soft";

/** 주문서의 상품 목록. 품절·가격 변경을 알리고 수량을 줄이거나 뺄 수 있다. */
export function OrderItems({ rows, edit, revised, submitting, focus, notice }: Props) {
  return (
    <ul className="mt-2 divide-y divide-surface-border">
      {rows.map(({ product, line, option, stock, price, oldPrice, optionChanged, blocked: shortage }, index) => (
        <ProductRow key={line.productId + ":" + (line.optionId ?? line.option)}
          className={`scroll-mt-24 py-4 ${shortage ? "-mx-3 my-1 rounded-2xl px-3 ring-2 ring-danger ring-inset" : ""}`}
          imageUrl={product?.imageUrl} imageFit={product?.imageFit}
          name={product?.name ?? "판매 중단 상품"} detail={`${option} · ${line.quantity}개`}
          price={!shortage && price != null ? won(price * line.quantity) : undefined}>
          <div ref={focus?.index === index ? notice : undefined} tabIndex={-1}
            className="rounded-md text-sm font-bold focus:outline-2 focus:outline-offset-2">
            {optionChanged && <p>옵션명이 변경됐어요.</p>}
            {oldPrice != null && price != null && <p>
              개당 가격 변경 <del>{won(oldPrice)}</del> → {won(price)}
            </p>}
            {shortage && <p className="text-danger">
              <span className="mr-1 inline-block rounded bg-danger-soft px-1.5 py-0.5">수정 필요</span>
              {price == null ? "판매가 중단됐거나 옵션이 없어요." : stock ? `남은 재고 ${stock}개` : "품절 · 재고 0개"}
            </p>}
          </div>
          {(shortage || revised) && <div className="mt-2 flex flex-wrap gap-2 text-sm font-bold">
            {stock > 0 && line.quantity > 1 && <button type="button" disabled={submitting} className={pill}
              onClick={() => edit(line, Math.min(stock, line.quantity - 1))}>
              {shortage ? `${stock}개로 줄이기` : "1개 줄이기"}
            </button>}
            <button type="button" disabled={submitting} className={pill} onClick={() => edit(line, 0)}>주문에서 빼기</button>
          </div>}
        </ProductRow>
      ))}
    </ul>
  );
}
