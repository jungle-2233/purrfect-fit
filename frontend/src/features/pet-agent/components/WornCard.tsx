import { useProducts } from "@/entities/product/useProducts";
import { hasSaleColors, isSizeSoldOut, wornOption } from "@/entities/product/wornOption";
import { AddToCartButton } from "@/components/AddToCartButton";
import { aimAtSize } from "@/components/dog-3d/nextOutfits";
import { won } from "@/entities/cart/cart";
import type { useTryOn } from "../try-on/useTryOn";
import type { HomeProduct } from "../types";
import { ProductDialogButton } from "./ProductDialog";
import { SizeNote } from "./SizeNote";

// 옷을 바꿀 때마다 사이즈·색상 칸이 사라졌다 나타난다. 가운데 정렬이면 그때마다 이름이 위아래로 움직여서 위쪽을 고정한다.
// 넓은 화면의 150px은 보통 카드 높이의 절반이라 거의 가운데로 보이고, 좁은 화면의 277px은 색상까지 있는 카드의 높이다.
const CARD = "flex h-full flex-col gap-4 max-lg:min-h-[277px] lg:before:h-[calc(50%-150px)] lg:before:shrink-0";
const ACTION = "h-[52px] rounded-full px-5 text-[15px] font-bold whitespace-nowrap";

/** 첫 화면 오른쪽: 지금 입은(입히지 못했으면 방금 누른) 옷의 사이즈를 고르고 담는다. 고른 사이즈는 강아지에게도 바로 입힌다. */
export function WornCard({ worn, petName, tryOn, onTakeOff }: {
  worn: HomeProduct; petName: string | null; tryOn: ReturnType<typeof useTryOn>;
  /** 넘기면 벗기기 버튼을 보여 준다. */
  onTakeOff?: () => void;
}) {
  const { colors, color, verdict, sizeText } = tryOn;
  const outfit = tryOn.isLoading ? null : tryOn.outfit;
  const { products: [product], ready, error, retry } = useProducts([worn.productId]);
  const saleOption = outfit && ready && product ? wornOption(product, color, outfit.sizeLabel) : "";
  const isSoldOut = (size: string) => !!product && isSizeSoldOut(product, color, size);
  const isPickedSoldOut = !!outfit && isSoldOut(outfit.sizeLabel);
  const name = worn.name.replaceAll("\n", " ");

  return (
    <div className={CARD}>
      <div className="space-y-1.5">
        <h2 className="text-[20px] font-bold leading-[1.35] tracking-[-0.02em] text-foreground">
          <ProductDialogButton key={worn.productId} productId={worn.productId} className="hover:underline">{name}</ProductDialogButton>
        </h2>
        <p className="text-[18px] font-medium tabular-nums text-foreground">
          {worn.price === null ? "가격 확인 필요" : won(worn.price)}
        </p>
      </div>
      {outfit ? (
        <>
          <div role="group" aria-label="사이즈" className="flex flex-wrap gap-2">
            {outfit.item.sizes.map(({ sizeLabel }) => {
              const isPicked = sizeLabel === outfit.sizeLabel;
              const soldOut = isSoldOut(sizeLabel);
              return (
                <button
                  key={sizeLabel}
                  type="button"
                  aria-pressed={isPicked}
                  aria-label={soldOut ? `${sizeLabel} 품절` : undefined}
                  onPointerEnter={() => aimAtSize(outfit, sizeLabel)}
                  onClick={() => tryOn.pickSize(sizeLabel)}
                  className={`h-12 min-w-12 rounded-full px-3 text-[15px] font-bold transition ${
                    soldOut ? `bg-white/40 line-through ${isPicked ? "border-2 border-brand text-brand" : "text-foreground-muted hover:bg-white/60"}`
                      : isPicked ? "bg-brand text-white" : "bg-white/60 text-brand hover:bg-white/90"
                  }`}
                >
                  {sizeLabel}
                </button>
              );
            })}
          </div>
          <p role="status" className="-mt-1.5 break-keep text-[14px] leading-[1.5] text-foreground-muted empty:hidden">
            {isPickedSoldOut && <span className="block">{outfit.sizeLabel} 사이즈는 품절이에요. 입혀보기만 돼요</span>}
            {verdict && !ready && !sizeText?.reason ? "\u00a0" // 상품 정보가 있어야 정할 수 있는 문구만 기다린다. 아래 버튼이 움직이지 않게 자리를 둔다
              : <SizeNote verdict={verdict} product={product} petName={petName} wornSize={outfit.sizeLabel} isGuessed={outfit.item.sizesGuessed} />}
          </p>
          {colors.length > 1 && (
            <div role="group" aria-label="입혀볼 색상" className="flex flex-wrap gap-2.5">
              {colors.map((option) => (
                <button
                  key={option.color}
                  type="button"
                  aria-label={option.color}
                  title={option.color}
                  aria-pressed={option.color === color}
                  onClick={() => tryOn.pickColor(option.color)}
                  style={{ backgroundColor: option.hex }}
                  className={`size-8 rounded-full border border-black/10 ${option.color === color ? "ring-2 ring-brand ring-offset-2" : ""}`}
                />
              ))}
              <span className="self-center text-[13px] text-foreground-muted">
                {product && hasSaleColors(product) ? saleOption : saleOption && "색상은 입혀보기만 돼요"}
              </span>
            </div>
          )}
        </>
      ) : (
        <p role="status" className="break-keep text-[14px] leading-[1.5] text-foreground-muted">{tryOn.failure ?? "옷을 입히는 중이에요."}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {outfit && (
          error ? <button type="button" onClick={retry}>상품 옵션 다시 불러오기</button>
            : !ready || isPickedSoldOut ? (
              <button type="button" disabled className={`${ACTION} bg-white/40 text-foreground-muted`}>
                {ready ? "품절" : "재고 확인 중…"}
              </button>
            )
            : !saleOption ? <p role="status">이 옵션은 구매할 수 없어요.</p>
            : <AddToCartButton
                key={`${worn.productId} ${saleOption}`}
                productId={worn.productId}
                option={saleOption}
                name={`${name} ${saleOption}`}
                label="장바구니 담기"
                className={`${ACTION} bg-brand text-white transition hover:bg-brand-hover disabled:opacity-60`}
              />
        )}
        <ProductDialogButton key={`${worn.productId} 상세보기`} productId={worn.productId}
          className={`${ACTION} bg-white/60 text-brand transition hover:bg-white/90`}>
          <span className="sr-only">{name} </span>상세보기
        </ProductDialogButton>
      </div>
      {onTakeOff && (
        <button type="button" onClick={onTakeOff} className="-mt-2 min-h-11 self-start text-[14px] font-bold text-brand hover:underline">
          벗기기
        </button>
      )}
    </div>
  );
}
