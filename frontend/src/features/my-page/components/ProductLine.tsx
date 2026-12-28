import Image from "next/image";
import { localImages } from "@/entities/product/localImages";
import { findProduct } from "../productInfo";

/** 상품 사진과 브랜드, 이름, 고른 옵션. name은 예시 상품 목록에 없는 상품일 때 쓰는 주문할 때의 이름이다. */
export function ProductLine({ productId, option, name }: { productId: string; option?: string; name?: string }) {
  const product = findProduct(productId);
  const imageUrl = product?.imageUrl ?? localImages[productId];

  return (
    <div className="flex min-w-0 items-center gap-4">
      <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
        {imageUrl && (
          <Image src={imageUrl} alt="" fill sizes="80px" className={product?.imageFit === "contain" ? "object-contain" : "object-cover"} />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold text-(--sub)">{product?.brand}</p>
        <p className="text-[15px] font-bold">{product?.name ?? (name || "지금은 없는 상품")}</p>
        {option && option !== "단일 상품" && <p className="mt-0.5 text-[13px] text-(--sub)">{option}</p>}
      </div>
    </div>
  );
}
