import Image from "next/image";
import { localImages } from "@/entities/product/localImages";
import { findProduct } from "../productInfo";

type Props = { productId: string; option?: string; name?: string; imageUrl?: string; serverProduct?: { brand: string; name: string; imageUrl: string } };

/** 자주 구매는 서버 상품을 우선하고 다른 화면은 기존 예시 상품과 주문 정보 순서를 유지한다. */
export function ProductLine({ productId, option, name, imageUrl: fallbackImage, serverProduct }: Props) {
  const product = serverProduct ? undefined : findProduct(productId);
  const imageUrl = serverProduct?.imageUrl || (product?.imageUrl ?? localImages[productId] ?? fallbackImage);

  return (
    <div className="flex min-w-0 items-center gap-4">
      <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
        {imageUrl && (
          <Image unoptimized={/^https?:/.test(imageUrl)} src={imageUrl} alt="" fill sizes="80px" className={product?.imageFit === "contain" ? "object-contain" : "object-cover"} />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold text-(--sub)">{serverProduct?.brand ?? product?.brand}</p>
        <p className="text-[15px] font-bold">{serverProduct?.name ?? product?.name ?? (name || "지금은 없는 상품")}</p>
        {option && option !== "단일 상품" && <p className="mt-0.5 text-[13px] text-(--sub)">{option}</p>}
      </div>
    </div>
  );
}
