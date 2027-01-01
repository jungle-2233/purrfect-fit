import { useId, useLayoutEffect, useRef } from "react";
import { AssetImage } from "@/components/AssetImage";
import { useProducts } from "@/entities/product/useProducts";
import { mainButton, subButton } from "./parts";

type Props = {
  dogName: string;
  productId: string;
  color: string;
  /** 내 강아지의 옷이면 벗길 수 있다. */
  onTakeOff?: () => void;
  onClose: () => void;
};

/** 들판의 강아지가 입은 옷이 어떤 상품인지 보여 주는 창. 상품은 새 창에서 열어 들판의 연결이 끊기지 않게 한다. */
export function OutfitCard({ dogName, productId, color, onTakeOff, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { products: [product], ready, error } = useProducts([productId]);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={({ target, currentTarget }) => { if (target === currentTarget) onClose(); }}
      className="m-auto w-[min(400px,92vw)] rounded-[30px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40"
    >
      <div className="flex flex-col gap-5 px-6 pt-5 pb-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id={title} className="text-[20px] leading-[1.4] font-bold tracking-[-0.02em] wrap-anywhere">{dogName}의 옷</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-[24px] leading-none text-foreground-muted hover:bg-surface-muted">×</button>
        </div>
        {product ? (
          <div className="flex items-center gap-4">
            <AssetImage src={product.imageUrl} alt="" loading="eager" className="size-[104px] shrink-0 rounded-[20px] bg-surface-muted object-cover" />
            <div className="min-w-0">
              <p className="text-[14px] text-foreground-muted">{product.brand}</p>
              <p className="line-clamp-3 text-[16px] leading-[1.4] font-bold break-keep wrap-anywhere">{product.name}</p>
              <p className="mt-1.5 text-[15px]"><strong>{product.price}</strong><span className="text-foreground-muted"> · {color}</span></p>
            </div>
          </div>
        ) : ready ? <p role="status" className="text-[15px] leading-[1.5] text-foreground-muted">{error ?? "지금은 팔지 않는 상품이에요."}</p>
          : <div role="status" aria-label="상품을 불러오는 중" className="skeleton-shimmer h-[104px] rounded-[20px]" />}
        {onTakeOff && <p className="text-[14px] leading-[1.5] text-foreground-muted">들판에 들어온 친구들도 이 옷을 볼 수 있어요. 샀는지는 보이지 않아요.</p>}
        <div className="flex gap-2.5 [&>*]:flex-1">
          {onTakeOff && <button type="button" onClick={onTakeOff} className={`${subButton} bg-surface-muted`}>벗기</button>}
          {product && <a href={`/products/${productId}`} target="_blank" rel="noopener" className={mainButton}>상품 보러 가기<span className="sr-only"> (새 창)</span></a>}
        </div>
      </div>
    </dialog>
  );
}
