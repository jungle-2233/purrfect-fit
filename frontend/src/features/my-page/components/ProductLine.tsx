import Image from "next/image";
import { findProduct } from "../productInfo";

/** 상품 사진과 브랜드, 이름, 고른 옵션 */
export function ProductLine({ productId, option }: { productId: string; option?: string }) {
  const product = findProduct(productId);

  return (
    <div className="flex min-w-0 items-center gap-4">
      <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-(--line) bg-(--field)">
        {product && (
          <Image src={product.imageUrl} alt="" fill sizes="80px" className={product.imageFit === "contain" ? "object-contain" : "object-cover"} />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold text-(--sub)">{product?.brand}</p>
        <p className="text-[15px] font-bold">{product?.name ?? "지금은 없는 상품"}</p>
        {option && option !== "단일 상품" && <p className="mt-0.5 text-[13px] text-(--sub)">{option}</p>}
      </div>
    </div>
  );
}
