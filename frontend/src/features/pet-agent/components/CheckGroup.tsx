import { AssetImage } from "@/components/AssetImage";
import { productImage } from "@/entities/product/api";
import { checkHint } from "../recommendationPanel";
import type { ShoppingProduct } from "../types";

const FIRST_COUNT = 3;

interface CheckGroupProps {
  items: ShoppingProduct[];
  /** 추천 상품이 없으면 펼친 채로 시작한다 */
  startsOpen: boolean;
  pickedCount: number;
  notice?: React.ReactNode;
  /** 접혀 있어 notice가 안 보이는 동안 제목 아래에 대신 보여 줄 짧은 말 */
  shortNotice?: string;
  children: (item: ShoppingProduct) => React.ReactNode;
}

function Chevron({ className }: { className: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 6 8 10.5 12.5 6" />
    </svg>
  );
}

/** 확인이 필요한 상품을 추천 상품과 섞이지 않게 한 묶음으로 접어 둔다. */
export function CheckGroup({ items, startsOpen, pickedCount, notice, shortNotice, children }: CheckGroupProps) {
  const rest = items.slice(FIRST_COUNT);
  const focus = "cursor-pointer list-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden";
  return (
    // 답변이 바뀌면 key로 새로 그려 처음 상태로 돌아간다.
    <details key={items.map(item => item.productId).join(",")} open={startsOpen} className="group/check rounded-[22px] bg-warn-soft">
      <summary className={`flex min-h-[68px] items-center gap-2 rounded-[22px] px-3.5 py-3 ${focus}`}>
        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 className="text-[15px] font-bold text-warn">확인이 필요한 상품 {items.length}</h3>
          <p className="text-[13px] text-foreground-muted">{checkHint(items)}{pickedCount > 0 && ` · ${pickedCount}개 고름`}</p>
          {notice && shortNotice && <p className="text-[13px] font-bold text-warn group-open/check:hidden">{shortNotice}</p>}
        </div>
        <div aria-hidden className="flex shrink-0 -space-x-3.5 group-open/check:hidden">
          {items.slice(0, FIRST_COUNT).map(item => (
            <AssetImage key={item.productId} src={productImage(item)} alt="" className="size-10 rounded-[12px] border-2 border-warn-soft object-cover" />
          ))}
        </div>
        <Chevron className="text-warn group-open/check:rotate-180" />
      </summary>
      <div className="space-y-1.5 px-1.5 pb-1.5">
        {notice}
        <ul aria-label="확인이 필요한 상품" className="space-y-1.5">{items.slice(0, FIRST_COUNT).map(children)}</ul>
        {rest.length > 0 && (
          <details className="group/rest">
            <summary className={`flex min-h-11 items-center justify-center gap-1 rounded-full text-[14px] font-bold text-warn ${focus}`}>
              {rest.length}개 <span className="group-open/rest:hidden">더 보기</span><span className="hidden group-open/rest:inline">접기</span>
              <Chevron className="group-open/rest:rotate-180" />
            </summary>
            <ul aria-label="확인이 필요한 나머지 상품" className="space-y-1.5">{rest.map(children)}</ul>
          </details>
        )}
      </div>
    </details>
  );
}
