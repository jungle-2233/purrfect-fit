import { useProducts } from "@/entities/product/useProducts";
import { hasTryOnColors, hasSaleColors, wornOption } from "@/entities/product/wornOption";
import { AddToCartButton } from "@/components/AddToCartButton";
import { won } from "@/entities/cart/cart";
import { ColorButtons, SizeButtons } from "../try-on/OutfitButtons";
import type { useTryOn } from "../try-on/useTryOn";
import type { HomeProduct } from "../types";
import { ProductDialogButton } from "./ProductDialog";
import { SizeNote } from "./SizeNote";

// 옷을 바꿀 때마다 사이즈·색상 칸이 사라졌다 나타난다. 가운데 정렬이면 그때마다 이름이 위아래로 움직여서 위쪽을 고정한다.
// 넓은 화면의 150px은 보통 카드 높이의 절반이라 거의 가운데로 보이고, 좁은 화면의 277px은 색상까지 있는 카드의 높이다.
const CARD = "flex h-full flex-col gap-4 max-lg:min-h-[277px] lg:before:h-[calc(50%-150px)] lg:before:shrink-0";

/** 첫 화면 오른쪽: 지금 입은(입히지 못했으면 방금 누른) 옷의 사이즈를 고르고 담는다. 고른 사이즈는 강아지에게도 바로 입힌다. */
export function WornCard({ worn, petName, tryOn }: { worn: HomeProduct; petName: string | null; tryOn: ReturnType<typeof useTryOn> }) {
  const { color, sizeText } = tryOn;
  const outfit = tryOn.isLoading ? null : tryOn.outfit;
  const multi = hasTryOnColors(worn.productId);
  const { products: [product], ready, error, retry } = useProducts(multi ? [worn.productId] : []);
  const saleOption = !outfit || !ready ? "" : product ? wornOption(product, color, outfit.sizeLabel)
    : multi ? "" : outfit.sizeLabel;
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
          <SizeButtons tryOn={tryOn} />
          <p role="status" className="-mt-1.5 break-keep text-[14px] leading-[1.5] text-foreground-muted empty:hidden">
            <SizeNote worn={worn} petName={petName} sizeText={sizeText} isGuessed={outfit.item.sizesGuessed} />
          </p>
          <ColorButtons tryOn={tryOn}>
            <span className="self-center text-[13px] text-foreground-muted">
              {product && hasSaleColors(product) ? saleOption : saleOption && "색상은 입혀보기만 돼요"}
            </span>
          </ColorButtons>
          {error ? <button type="button" onClick={retry}>상품 옵션 다시 불러오기</button>
            : !saleOption ? <p role="status">{ready ? "이 옵션은 구매할 수 없어요." : "옵션 확인 중…"}</p>
            : <AddToCartButton
            key={`${worn.productId} ${saleOption}`}
            productId={worn.productId}
            option={saleOption}
            name={`${name} ${saleOption}`}
            label="장바구니에 담기"
            className="h-[52px] rounded-full bg-brand px-7 text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
          />}
        </>
      ) : (
        <p role="status" className="break-keep text-[14px] leading-[1.5] text-foreground-muted">{tryOn.failure ?? "옷을 입히는 중이에요."}</p>
      )}
      {tryOn.failure && (
        <ProductDialogButton key={`${worn.productId} 자세히`} productId={worn.productId}
          className="flex h-[52px] items-center justify-center rounded-full bg-white px-7 text-[15px] font-bold text-brand transition hover:bg-brand-soft">
          상품 자세히 보기
        </ProductDialogButton>
      )}
    </div>
  );
}
