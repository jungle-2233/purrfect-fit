import { useContext } from "react";
import { ShoppingReadOnly } from "../shoppingReadOnly";
import { CardWatch } from "../try-on/useVisibleCards";
import { AssetImage } from "@/components/AssetImage";
import { HeartIcon } from "@/components/HeartIcon";
import { won } from "@/entities/cart/cart";
import { productImage } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import { ALLERGY_PROMPT, cardReasons, cardSummary, exclusionReason } from "../recommendationPanel";
import type { SizeBadge } from "../try-on/sizeText";
import type { ShoppingProduct, ShoppingRow } from "../types";
import type { ConversationFitting } from "../productConclusion";
import { ProductDialogButton } from "./ProductDialog";

interface BagRowProps {
  stockVerdict?: "recommended" | "needs_check" | "excluded";
  notice?: string;
  /** 입혔거나 추천한 사이즈의 판정 */
  fitting?: SizeBadge;
  judged?: ShoppingRow;
  measurements?: ConversationFitting["measurements"];
  children?: React.ReactNode;
  item: ShoppingProduct;
  petId: string;
  needsCheck?: boolean;
  variant?: { color: string; size: string; choices: { name: string; hex?: string; status?: string }[]; choose: (color: string) => void };
  /** 강아지에게 입히거나 먹여 볼 수 있는 상품. label은 사진에 붙고, toggle이 없으면 아직 해 볼 수 없다 */
  preview?: { isOn: boolean; label: string; toggle?: () => void };
  /** 카드를 누르면 고른다. 없으면 고를 수 없는 상품이라 입혀 보기만 한다 */
  pick?: { isPicked: boolean; toggle: () => void };
}

/** 고른 상품 한 칸: 누르면 고르면서 입혀 보고, 하트로 찜하고, 이름 옆 >로 자세히 본다. */
export function BagRow({ item, petId, needsCheck = false, preview, pick, variant, stockVerdict, notice, fitting, judged, measurements, children }: BagRowProps) {
  const { liked, toggle: toggleWish } = useWishlist(item.productId);
  const readOnly = useContext(ShoppingReadOnly);
  const watch = useContext(CardWatch);
  const sizeId = item.size.recommendedSizeId;
  const summary = cardSummary(item, needsCheck, fitting);
  const excluded = stockVerdict === "excluded";
  const badge = excluded ? null : summary.badge;
  const notes = excluded ? [exclusionReason(item)]
    : notice && notice !== ALLERGY_PROMPT ? [notice] : summary.notes;
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: notice || cardReasons(item, needsCheck).join(" ") } : {}),
  };

  const isPressed = pick ? pick.isPicked : !!preview?.isOn;
  const press = pick?.toggle ?? preview?.toggle;

  return (
    <li ref={watch} data-product-id={item.productId} className={`relative isolate flex flex-col gap-3 rounded-[22px] bg-white p-3 transition ${isPressed ? "ring-[3px] ring-brand ring-inset" : ""} ${press && !isPressed ? "hover:bg-white/70" : ""}`}>
      {/* 카드 전체가 버튼이다. 안의 다른 버튼은 z-10으로 이 위에 올린다. */}
      {press && (
        <button type="button" disabled={readOnly} aria-pressed={isPressed} aria-label={`${item.name} ${pick ? "고르기" : "미리 보기"}${preview?.label ? `, ${preview.label}` : ""}`} onClick={press}
          className="absolute inset-0 rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" />
      )}
      <div className="flex items-center gap-3">
        {/* 사진이 카드 버튼을 덮어서, 사진을 눌러도 버튼이 눌리게 비켜 준다 */}
        <div className="pointer-events-none relative size-[72px] shrink-0 self-start">
          <AssetImage src={productImage(item)} alt="" loading="eager" className="size-full rounded-[16px] object-cover" />
          {preview?.label && (
            <span className={`absolute bottom-1.5 left-1/2 w-max -translate-x-1/2 rounded-full px-2 py-0.5 text-[12px] leading-[1.4] font-bold ${preview.isOn ? "bg-brand text-white" : "bg-white text-foreground-muted"}`}>{preview.label}</span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center">
            <p className="line-clamp-2 min-w-0 text-[14px] leading-[1.35] font-bold text-foreground">
              {stockVerdict && `${{ recommended: "추천", needs_check: "확인 필요", excluded: "제외" }[stockVerdict]} · `}
              {item.name}
            </p>
            <ProductDialogButton productId={item.productId} query={query} fitting={{
              verdict: judged?.fittings?.[item.productId], chestCm: judged?.chestCm, previousChest: judged?.previousChest, measurements,
            }}
              className="relative z-10 -my-3 -ml-2.5 grid size-11 shrink-0 place-items-center rounded-full text-foreground-muted hover:text-brand">
              <span className="sr-only">{item.name} 상세보기</span>
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </ProductDialogButton>
          </div>
          <p className="flex flex-wrap gap-x-2.5 text-[14px] leading-[1.4] font-bold">
            <span className="tabular-nums">{won(item.price)}</span>
            {badge && <span className={badge.isSafe ? "text-safe" : "text-warn"}>{badge.text}</span>}
          </p>
          {notes.map((note) => (
            <p key={note} className={`text-[13px] leading-[1.4] ${needsCheck && note === notes[0] ? "text-warn" : "text-foreground-muted"}`}>{note}</p>
          ))}
          {pick?.isPicked && variant && variant.choices.length > 0 && (
            <div role="group" aria-label={`${item.name} 색상`} className="relative z-10 flex flex-wrap gap-2 self-start">
              {variant.choices.map(({ name, hex, status }) => (
                <button key={name} type="button" aria-label={status ? `${name} ${status}` : name} title={status ? `${name} · ${status}` : name}
                  aria-pressed={name === variant.color} disabled={readOnly || (!!status && name !== variant.color)}
                  onClick={() => variant.choose(name)} style={{ backgroundColor: hex }}
                  className={`size-7 rounded-full border border-black/10 disabled:cursor-not-allowed disabled:opacity-30 ${name === variant.color ? "ring-2 ring-brand ring-offset-2" : ""}`} />
              ))}
            </div>
          )}
        </div>
        <button type="button" disabled={readOnly} aria-pressed={liked} aria-label={`${item.name} 찜하기`} onClick={toggleWish}
          className="relative z-10 -my-1.5 -mr-1.5 grid size-11 shrink-0 place-items-center self-start rounded-full hover:bg-brand-soft">
          <HeartIcon filled={liked} />
        </button>
      </div>
      {children && <div inert={readOnly} className="relative z-10">{children}</div>}
    </li>
  );
}
