import type { ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";

type Props = {
  imageUrl?: string;
  imageFit?: string;
  name: string;
  detail: string;
  price?: string;
  className?: string;
  children?: ReactNode;
};

/** 주문서와 주문 완료 화면의 상품 한 줄 */
export function ProductRow({ imageUrl, imageFit, name, detail, price, className = "py-4", children }: Props) {
  return (
    <li className={`flex items-center gap-4 ${className}`}>
      <AssetImage src={imageUrl ?? ""} alt=""
        className={`size-16 shrink-0 rounded-2xl bg-surface sm:size-[72px] ${imageFit === "contain" ? "object-contain" : "object-cover"}`} />
      <div className="min-w-0 flex-1">
        <p className="font-bold [overflow-wrap:anywhere]">{name}</p>
        <p className="mt-0.5 text-sm text-foreground-muted">{detail}</p>
        {children}
      </div>
      {price && <strong className="whitespace-nowrap tabular-nums">{price}</strong>}
    </li>
  );
}
