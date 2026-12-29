import { AssetImage } from "@/components/AssetImage";
import { won } from "@/entities/cart/cart";
import { productImage } from "@/entities/product/api";
import { ALLERGY_PROMPT, cardReasons, exclusionReason } from "../recommendationPanel";
import type { ShoppingProduct } from "../types";
import { ProductDialogButton } from "./ProductDialog";

const ACTION = "min-h-11 flex-1 rounded-full px-3 text-center! text-[14px] font-bold transition";

interface BagRowProps {
  stockVerdict?: "recommended" | "needs_check" | "excluded";
  notice?: string;
  children?: React.ReactNode;
  item: ShoppingProduct;
  petId: string;
  needsCheck?: boolean;
  variant?: { color: string; size: string; choices: string[]; choose: (color: string) => void };
  /** 강아지에게 입히거나 먹여 보는 버튼. 없으면 상세보기만 넓게 보여 준다 */
  preview?: { isOn: boolean; label: string; toggle: () => void };
  /** 없으면 고를 수 없는 상품이다 */
  pick?: { isPicked: boolean; toggle: () => void };
}

/** 고른 상품 한 칸: 담을지 고르고, 입혀 보고, 자세히 본다. */
export function BagRow({ item, petId, needsCheck = false, preview, pick, variant, stockVerdict, notice, children }: BagRowProps) {
  const sizeId = item.size.recommendedSizeId;
  const notes = stockVerdict === "excluded" ? [exclusionReason(item)]
    : notice ? [notice] : cardReasons(item, needsCheck);
  const shownNotes = notes.filter((note) => note !== ALLERGY_PROMPT); // 목록 위에서 한 번만 안내한다
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: notes.join(" ") } : {}),
  };

  return (
    <li className={`relative flex flex-col gap-3 rounded-[22px] p-3 transition ${pick?.isPicked ? "bg-white" : "bg-white/55"}`}>
      <div className="flex gap-3">
        <AssetImage src={productImage(item)} alt="" loading="eager" className="size-[84px] shrink-0 rounded-[16px] object-cover" />
        <div className={`flex min-w-0 flex-1 flex-col gap-1 ${pick ? "pr-9" : ""}`}>
          <p className="text-[14px] font-bold leading-[1.35] text-foreground">
            {stockVerdict && `${{ recommended: "추천", needs_check: "확인 필요", excluded: "제외" }[stockVerdict]} · `}
            {item.name}
          </p>
          {shownNotes.map((note) => (
            <p key={note} className={`text-[13px] leading-[1.4] ${needsCheck && note === shownNotes[0] ? "text-warn" : "text-foreground-muted"}`}>{note}</p>
          ))}
          <p className="mt-auto text-[15px] font-bold tabular-nums">{won(item.price)}</p>
        </div>
      </div>
      {pick?.isPicked && variant && variant.choices.length > 0 && (
        <label className="flex items-center justify-between gap-2 text-sm">
          색상 · {variant.size}
          <select aria-label={`${item.name} 색상`} value={variant.color} className="rounded-lg border p-2"
            onChange={event => variant.choose(event.currentTarget.value)}>
            <option value="" disabled>색상 선택</option>
            {variant.choices.map(color => <option key={color}>{color}</option>)}
          </select>
        </label>
      )}
      <div className="flex gap-2">
        {preview && (
          <button type="button" aria-pressed={preview.isOn} aria-label={`${item.name} ${preview.label}`} onClick={preview.toggle}
            className={`${ACTION} ${preview.isOn ? "bg-brand text-white hover:bg-brand-hover" : "bg-brand-soft text-brand hover:opacity-80"}`}>
            {preview.label}
          </button>
        )}
        <ProductDialogButton productId={item.productId} query={query} className={`${ACTION} bg-surface-muted text-brand hover:bg-brand-soft`}>
          <span className="sr-only">{item.name} </span>상세보기
        </ProductDialogButton>
      </div>
      {children}
      {pick && (
        <label className="absolute top-0 right-0 flex size-12 cursor-pointer items-center justify-center">
          <span className="sr-only">{item.name} 담을 상품으로 고르기</span>
          <input type="checkbox" checked={pick.isPicked} onChange={pick.toggle}
            className="peer size-[26px] cursor-pointer appearance-none rounded-full border-2 border-brand/30 bg-white transition checked:border-brand checked:bg-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" />
          <svg aria-hidden viewBox="0 0 18 18" className="pointer-events-none absolute hidden size-[16px] text-white peer-checked:block" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3.5 9.5 3.6 3.6 7.4-8" />
          </svg>
        </label>
      )}
    </li>
  );
}
