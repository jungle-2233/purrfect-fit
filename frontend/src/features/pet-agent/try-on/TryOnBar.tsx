import Link from "next/link";
import { wearProduct } from "@/entities/product/wornProduct";
import { ColorButtons, SizeButtons } from "./OutfitButtons";
import type { useTryOn } from "./useTryOn";

const TEXT_BUTTON = "min-h-9 shrink-0 text-[14px] font-bold text-foreground-muted underline underline-offset-4 hover:text-brand";

/** 입혀 보고 있는 옷의 사이즈·색상을 바꾸고 벗기는 칸. 첫 화면의 옷 카드(WornCard)와 같은 모양이다. */
export function TryOnBar({ tryOn }: { tryOn: ReturnType<typeof useTryOn> }) {
  const { outfit, productId, sizeText, isDressing, failure } = tryOn;

  if (failure) {
    return (
      <p role="status" className="flex items-center gap-3 break-keep text-[14px] leading-[1.5] text-foreground">
        {failure}
        <button type="button" onClick={tryOn.closeFailure} className={TEXT_BUTTON}>
          닫기
        </button>
      </p>
    );
  }
  if (productId === null) return null;

  return (
    <div role="group" aria-label="입혀 본 옷" className="flex max-w-full flex-col items-center gap-2">
      <div className="flex max-w-full items-center gap-3">
        <strong className="min-w-0 truncate text-[18px] leading-[1.35] tracking-[-0.02em] text-foreground">{outfit?.item.name ?? "입혀보기"}</strong>
        <button type="button" onClick={() => wearProduct(null)} className={TEXT_BUTTON}>
          벗기기
        </button>
      </div>
      {outfit && (
        // 좁은 노트북에서도 색상 다섯 개까지 한 줄에 들어가는 크기
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
          <SizeButtons tryOn={tryOn} className="h-10 min-w-10" />
          <ColorButtons tryOn={tryOn} className="size-6" />
        </div>
      )}
      <div className="break-keep text-center text-[14px] leading-[1.5] text-foreground-muted">
        {sizeText && (
          <p className="font-bold text-foreground">
            {sizeText.title}
            {sizeText.reason && <span className="block text-[13px] font-medium">{sizeText.reason}</span>}
          </p>
        )}
        <p role="status">
          {isDressing ? (
            "옷을 입히는 중이에요"
          ) : (
            <>
              {outfit?.item.sizesGuessed ? "사이즈표가 없어 크기는 예시예요" : "입은 모습은 참고용이에요"}
              {" · "}
              <Link href={`/products/${productId}`} className="font-semibold text-brand underline underline-offset-3">
                사이즈 확인
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
