import type { ReactNode, Ref } from "react";
import type { Purchase } from "../types";

type Props = { purchase: Purchase | null; buttonRef: Ref<HTMLButtonElement>; icon: ReactNode; arrow: ReactNode; onOpen: () => void; onRemove: () => void };

/** 태그한 상품을 보여 주는 줄. 누르면 직접 고르고, 빼기로 태그를 지운다. */
export function TagRow({ purchase, buttonRef, icon, arrow, onOpen, onRemove }: Props) {
  const [title, detail] = purchase
    ? [purchase.name, "태그한 상품 · 눌러서 바꾸기"]
    : ["산 상품 태그", "선택 · 배송 완료된 상품만 고를 수 있어요"];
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
      {purchase && <button type="button" aria-label={`${purchase.name} 태그 빼기`} onClick={onRemove} className="mr-4 min-h-11 shrink-0 cursor-pointer rounded-full px-3 text-[14px] font-bold text-brand hover:bg-surface">빼기</button>}
    </div>
  );
}
