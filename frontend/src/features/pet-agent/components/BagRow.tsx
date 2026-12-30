import { AssetImage } from "@/components/AssetImage";
import { HeartIcon } from "@/components/HeartIcon";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import { won } from "@/entities/cart/cart";
import { productImage } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import { ALLERGY_PROMPT, cardReasons, cardSummary, exclusionReason, fitReasons } from "../recommendationPanel";
import type { ShoppingProduct } from "../types";
import { FitReason } from "./FitReason";
import { ProductDialogButton } from "./ProductDialog";

const ACTION = "min-h-11 flex-1 rounded-full px-3 text-center! text-[14px] font-bold transition";

interface BagRowProps {
  stockVerdict?: "recommended" | "needs_check" | "excluded";
  notice?: string;
  fitting?: string;
  children?: React.ReactNode;
  item: ShoppingProduct;
  petId: string;
  needsCheck?: boolean;
  variant?: { color: string; size: string; choices: { name: string; hex?: string; status?: string }[]; choose: (color: string) => void };
  /** 강아지에게 입히거나 먹여 보는 버튼. 없으면 상세보기만 넓게 보여 준다 */
  preview?: { isOn: boolean; label: string; /** 없으면 아직 누를 수 없다 */ toggle?: () => void };
  /** 없으면 고를 수 없는 상품이다 */
  pick?: { isPicked: boolean; toggle: () => void };
}

/** 고른 상품 한 칸: 담을지 고르고, 찜하고, 입혀 보고, 자세히 본다. */
export function BagRow({ item, petId, needsCheck = false, preview, pick, variant, stockVerdict, notice, fitting, children }: BagRowProps) {
  const { liked, toggle: toggleWish } = useWishlist(item.productId);
  const sizeId = item.size.recommendedSizeId;
  const summary = cardSummary(item, needsCheck, fitting);
  const excluded = stockVerdict === "excluded";
  const badge = excluded ? null : summary.badge;
  const notes = excluded ? [exclusionReason(item)]
    : notice && notice !== ALLERGY_PROMPT ? [notice] : summary.notes;
  const reasons = excluded || notice ? [] : fitReasons(item, needsCheck);
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: notice || cardReasons(item, needsCheck).join(" ") } : {}),
  };

  return (
    <li data-product-id={item.productId} className={`relative flex flex-col gap-3 rounded-[22px] p-3 transition ${pick?.isPicked ? "bg-white/80" : "bg-white/45"}`}>
      <div className="flex gap-3">
        <AssetImage src={productImage(item)} alt="" loading="eager" className="size-[84px] shrink-0 rounded-[16px] object-cover" />
        <div className={`flex min-w-0 flex-1 flex-col gap-1.5 ${pick ? "pr-9" : ""}`}>
          <p className="text-[14px] font-bold leading-[1.35] text-foreground">
            {stockVerdict && `${{ recommended: "추천", needs_check: "확인 필요", excluded: "제외" }[stockVerdict]} · `}
            {item.name}
          </p>
          {badge && (
            <p className={`flex items-center gap-1 self-start rounded-full px-2.5 py-1 text-[12px] leading-[1.4] font-bold ${badge.isSafe ? "bg-safe-soft text-safe" : "bg-warn-soft text-warn"}`}>
              {badge.isSafe && (
                <svg aria-hidden viewBox="0 0 18 18" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3.5 9.5 3.6 3.6 7.4-8" />
                </svg>
              )}
              {badge.text}
            </p>
          )}
          {reasons.length > 0 && (
            <FitReason productName={item.name} sizeLabel={variant?.size || item.size.recommendedSizeLabel!} reasons={reasons} />
          )}
          {notes.map((note) => (
            <p key={note} className={`text-[13px] leading-[1.4] ${needsCheck && note === notes[0] ? "text-warn" : "text-foreground-muted"}`}>{note}</p>
          ))}
          <div className={`mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 ${pick ? "-mr-9" : ""}`}>
            <p className="text-[15px] leading-[1.2] font-bold tabular-nums">{won(item.price)}</p>
            {pick?.isPicked && variant && variant.choices.length > 0 && (
              <div role="group" aria-label={`${item.name} 색상`} className="flex flex-wrap gap-2">
                {variant.choices.map(({ name, hex, status }) => (
                  <button key={name} type="button" aria-label={status ? `${name} ${status}` : name} title={status ? `${name} · ${status}` : name}
                    aria-pressed={name === variant.color} disabled={!!status && name !== variant.color}
                    onClick={() => variant.choose(name)} style={{ backgroundColor: hex }}
                    className={`size-7 rounded-full border border-black/10 disabled:cursor-not-allowed disabled:opacity-30 ${name === variant.color ? "ring-2 ring-brand ring-offset-2" : ""}`} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-pressed={liked} aria-label={`${item.name} 찜하기`} onClick={toggleWish}
          className={`grid size-11 shrink-0 place-items-center rounded-full border transition ${liked ? "border-transparent bg-danger-soft" : "border-brand/50 bg-white hover:bg-brand-soft"}`}>
          <HeartIcon filled={liked} />
        </button>
        {preview && (
          <button type="button" aria-pressed={preview.isOn} aria-label={`${item.name} ${preview.label}`} onClick={preview.toggle} disabled={!preview.toggle}
            className={`${ACTION} ${preview.isOn ? "bg-brand text-white hover:bg-brand-hover" : "bg-brand-soft text-brand enabled:hover:opacity-80 disabled:cursor-not-allowed disabled:bg-[#efecea] disabled:text-[#8f8681]"}`}>
            {!preview.toggle && (
              <svg aria-hidden viewBox="0 0 18 18" className="mr-1.5 inline size-4 align-[-3px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="9" r="7" /><path d="M9 5v4l2.5 1.5" />
              </svg>
            )}
            {preview.label}
          </button>
        )}
        <ProductDialogButton productId={item.productId} query={query} className={`${ACTION} bg-white/70 text-brand hover:bg-white`}>
          <span className="sr-only">{item.name} </span>상세보기
        </ProductDialogButton>
      </div>
      {children}
      {pick && (
        <label className="absolute top-0 right-0 flex size-12 cursor-pointer items-center justify-center">
          <span className="sr-only">{item.name} 담을 상품으로 고르기</span>
          <RoundCheckbox checked={pick.isPicked} onChange={pick.toggle} />
        </label>
      )}
    </li>
  );
}
