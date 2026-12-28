import Link from "next/link";
import { wearProduct } from "@/entities/product/wornProduct";
import type { useTryOn } from "./useTryOn";

const PANEL =
  "shadow-pawfit-sm flex w-max max-w-full flex-col items-center gap-1 rounded-[16px] bg-white/95 px-[12px] py-[7px] text-[12px]";
const TEXT_BUTTON = "whitespace-nowrap font-bold text-foreground-muted hover:text-brand";

/** 입혀 보고 있는 옷의 사이즈·색상을 바꾸고 벗기는 칸 */
export function TryOnBar({ tryOn }: { tryOn: ReturnType<typeof useTryOn> }) {
  const { outfit, productId, colors, color, sizeText, isDressing, failure } = tryOn;

  if (failure) {
    return (
      <div role="status" className={PANEL}>
        <p className="flex gap-2 break-keep font-medium text-foreground">
          {failure}
          <button type="button" onClick={tryOn.closeFailure} className={TEXT_BUTTON}>
            닫기
          </button>
        </p>
      </div>
    );
  }
  if (productId === null) return null;

  return (
    <div role="group" aria-label="입혀 본 옷" className={PANEL}>
      <div className="flex w-full items-center justify-between gap-3">
        <strong className="min-w-0 truncate text-sm">{outfit?.item.name ?? "입혀보기"}</strong>
        <button type="button" onClick={() => wearProduct(null)} className={TEXT_BUTTON + " min-h-8"}>
          벗기기
        </button>
      </div>
      {outfit && (
        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
          <div role="group" aria-label="사이즈" className="flex gap-1">
            {outfit.item.sizes.map(({ sizeLabel }) => (
              <button
                key={sizeLabel}
                type="button"
                aria-pressed={sizeLabel === outfit.sizeLabel}
                onClick={() => tryOn.pickSize(sizeLabel)}
                className={`h-[26px] min-w-[28px] rounded-full px-2 font-bold transition ${
                  sizeLabel === outfit.sizeLabel
                    ? "bg-brand text-white"
                    : "bg-surface-muted text-foreground-muted hover:text-brand"
                }`}
              >
                {sizeLabel}
              </button>
            ))}
          </div>
          {colors.length > 1 && (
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
      )}
      {sizeText && (
        <p className="break-keep text-center font-bold text-foreground">
          {sizeText.title}
          {sizeText.reason && <span className="block text-[11px] font-medium">{sizeText.reason}</span>}
        </p>
      )}
      <p role="status" className="break-keep text-center text-[11px] font-medium text-foreground-muted">
        {isDressing ? (
          "옷을 입히는 중이에요"
        ) : (
          <>
            {outfit?.item.sizesGuessed ? "사이즈표가 없어 크기는 예시예요" : "입은 모습은 참고용이에요"}
            {" · "}
            <Link href={`/products/${productId}`} className="font-bold text-brand hover:underline">
              사이즈 확인
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
