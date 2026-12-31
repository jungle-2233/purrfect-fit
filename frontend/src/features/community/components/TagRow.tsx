import type { ReactNode, Ref } from "react";
import type { ProductTag } from "../hooks/useProductTag";

const NO_TAG: Record<ProductTag["status"], [string, string]> = {
  idle: ["산 상품 태그", "사진을 넣으면 AI가 산 상품을 찾아 넣어요"],
  looking: ["사진 속 상품을 찾고 있어요", "산 상품과 비교하는 중이에요"],
  found: ["", ""],
  none: ["산 상품을 찾지 못했어요", "눌러서 직접 고를 수 있어요"],
  picked: ["산 상품 태그", "선택 · 배송 완료된 상품만 고를 수 있어요"],
};

type Props = { tag: ProductTag; buttonRef: Ref<HTMLButtonElement>; icon: ReactNode; arrow: ReactNode; onOpen: () => void; onRemove: () => void };

/** 태그한 상품을 보여 주는 줄. 누르면 직접 고르고, 빼기로 태그를 지운다. */
export function TagRow({ tag: { status, purchase }, buttonRef, icon, arrow, onOpen, onRemove }: Props) {
  const [title, detail] = purchase
    // 임시 문구. AI 인식 API를 연결하면 "예시"를 뺀다.
    ? [purchase.product.name, status === "found" ? "예시 · AI가 찾은 상품 · 눌러서 바꾸기" : "태그한 상품 · 눌러서 바꾸기"]
    : NO_TAG[status];
  return (
    <div className="flex items-center border-y border-surface-border">
      <button ref={buttonRef} type="button" onClick={onOpen} className="flex min-h-[72px] min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pr-3 pl-6 text-left -outline-offset-2 hover:bg-surface/50">
        <span className="text-brand">{icon}</span>
        <span role="status" className="min-w-0 flex-1 leading-[1.4]">
          <b className="block truncate text-[15px]">{title}</b>
          <span className="text-[13px] break-keep text-foreground-muted">{detail}</span>
        </span>
        {!purchase && <span className="pr-3">{arrow}</span>}
      </button>
      {purchase && <button type="button" aria-label={`${purchase.product.name} 태그 빼기`} onClick={onRemove} className="mr-4 min-h-11 shrink-0 cursor-pointer rounded-full px-3 text-[14px] font-bold text-brand hover:bg-surface">빼기</button>}
    </div>
  );
}
