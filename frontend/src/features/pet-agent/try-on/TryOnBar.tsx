import Link from "next/link";
import { AddToCartButton } from "@/components/AddToCartButton";
import { AssetImage } from "@/components/AssetImage";
import { useProducts } from "@/entities/product/useProducts";
import { wearProduct } from "@/entities/product/wornProduct";
import type { useTryOn } from "./useTryOn";

const TEXT_BUTTON = "whitespace-nowrap font-medium text-foreground-muted hover:text-brand";
// 담기 버튼과 오류 문구를 이 줄에 바로 놓아, 오류가 버튼 폭에 갇히지 않고 아래 한 줄을 다 쓰게 한다
const CART_SLOT = "contents [&>div]:contents [&_[role=alert]]:order-last [&_[role=alert]]:basis-full";

/** 입혀 보고 있는 옷. 사이즈·색상을 바꾸고, 담고, 벗긴다. */
export function TryOnBar({ tryOn }: { tryOn: ReturnType<typeof useTryOn> }) {
  const { outfit, productId, colors, color, sizeText, isDressing, failure } = tryOn;
  const [product] = useProducts(productId ? [productId] : []).products;

  if (failure) {
    return (
      <p role="status" className="mb-2 flex justify-between gap-2 break-keep px-1 text-[12px] font-medium text-foreground">
        {failure}
        <button type="button" onClick={tryOn.closeFailure} className={TEXT_BUTTON}>
          닫기
        </button>
      </p>
    );
  }
  if (productId === null) return null;

  // 앞 옷의 사이즈로 새 옷을 담지 않게 한다.
  const current = tryOn.isOutfitCurrent ? outfit : null;
  const name = product?.name ?? current?.item.name ?? "옷";

  return (
    <div role="group" aria-label="입혀 본 옷" className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <AssetImage src={product?.imageUrl ?? ""} alt="" loading="eager" width={48} height={48}
        className="size-[48px] shrink-0 rounded-[12px] bg-white object-cover" />
      <div className="min-w-0 flex-1 basis-[84px] text-[11px] leading-[17px]">
        <p className="font-bold text-brand">지금 입은 옷</p>
        <p title={name} className="truncate text-[14px] font-bold leading-[20px] text-foreground">{name}</p>
        <p className="flex gap-2.5">
          <Link href={`/products/${productId}`} className={TEXT_BUTTON}>상세 보기 ›</Link>
          <button type="button" onClick={() => wearProduct(null)} className={TEXT_BUTTON}>벗기기</button>
        </p>
      </div>
      {current && (
        <>
          <div role="group" aria-label="사이즈" className="flex flex-wrap gap-1">
            {current.item.sizes.map(({ sizeLabel }) => (
              <button
                key={sizeLabel}
                type="button"
                aria-pressed={sizeLabel === current.sizeLabel}
                onClick={() => tryOn.pickSize(sizeLabel)}
                className={`h-[32px] min-w-[30px] rounded-[9px] px-1.5 text-[12px] font-bold transition ${
                  sizeLabel === current.sizeLabel
                    ? "bg-brand-soft text-brand"
                    : "bg-white text-foreground-muted hover:text-brand"
                }`}
              >
                {sizeLabel}
              </button>
            ))}
          </div>
          <div className={CART_SLOT}>
            <AddToCartButton
              key={productId}
              productId={productId}
              option={current.sizeLabel}
              name={name}
              label="담기"
              className="ml-auto h-[34px] shrink-0 rounded-[10px] bg-brand px-3 text-[13px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
            />
          </div>
        </>
      )}
      <div className="flex basis-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[11px]">
        <div role="status" className="break-keep font-medium text-foreground-muted">
          {isDressing ? "옷을 입히는 중이에요" : (
            <>
              {sizeText && <strong className="block text-[12px] text-foreground">{sizeText.title}</strong>}
              {sizeText?.reason && <span className="block text-foreground">{sizeText.reason}</span>}
              {outfit?.item.sizesGuessed ? "사이즈표가 없어 크기는 예시예요" : "입은 모습은 참고용이에요"}
            </>
          )}
        </div>
        {current && colors.length > 1 && (
          <div role="group" aria-label="색상" className="flex gap-1.5">
            {colors.map((option) => (
              <button
                key={option.color}
                type="button"
                aria-label={option.color}
                title={option.color}
                aria-pressed={option.color === color}
                onClick={() => tryOn.pickColor(option.color)}
                style={{ backgroundColor: option.hex }}
                className={`size-[20px] rounded-full border border-black/10 ${
                  option.color === color ? "ring-2 ring-brand ring-offset-1" : ""
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
