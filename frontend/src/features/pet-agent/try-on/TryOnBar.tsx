import type { ReactNode } from "react";
import { wearProduct } from "@/entities/product/wornProduct";
import { ProductDialogButton } from "../components/ProductDialog";
import type { useTryOn } from "./useTryOn";

const PILL = "shadow-pawfit-sm flex w-max max-w-full rounded-[26px] bg-white";
const DIVIDER = <span aria-hidden className="h-8 w-px shrink-0 bg-surface-border" />;

/** 사이즈와 색상 대신 짧은 말만 보여 주는 알약 */
function MessagePill({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div role="status" className={`${PILL} mt-[30px] min-h-[52px] items-center gap-2 py-1 pr-1 pl-5 text-[14px] leading-[1.5] text-foreground`}>
      <p className="break-keep">{children}</p>
      {action}
    </div>
  );
}

function TakeOffButton() {
  return (
    <button type="button" aria-label="벗기기" title="벗기기" onClick={() => wearProduct(null)}
      className="grid size-11 shrink-0 place-items-center rounded-full text-[22px] text-foreground-muted hover:bg-surface-muted">
      <span aria-hidden>×</span>
    </button>
  );
}

/** 강아지 아래에서 입은 옷의 사이즈·색상을 바꾸고 벗기는 알약. 안내는 필요할 때만 아래에 한 줄 나온다. */
export function TryOnBar({ tryOn }: { tryOn: ReturnType<typeof useTryOn> }) {
  const { productId, colors, color, sizeText, isDressing, failure } = tryOn;
  const outfit = tryOn.isLoading ? null : tryOn.outfit; // 불러오는 동안은 앞에 입은 옷이다

  if (failure) {
    return (
      <MessagePill action={
        <button type="button" onClick={tryOn.closeFailure} className="min-h-11 shrink-0 rounded-full px-4 font-bold text-foreground-muted hover:bg-surface-muted">
          닫기
        </button>
      }>
        {failure}
      </MessagePill>
    );
  }
  if (productId === null) return null;
  if (!outfit) return <MessagePill action={<TakeOffButton />}>옷을 입히는 중이에요</MessagePill>;

  const { name, sizes, sizesGuessed } = outfit.item;
  const isManyColors = colors.length > 2;
  const note = isDressing ? "옷을 입히는 중이에요"
    : sizesGuessed && !sizeText?.reason ? "사이즈표가 없어 크기는 예시예요"
    : sizeText?.short;

  return (
    <div role="group" aria-label="입혀 본 옷" className="flex max-w-full flex-col items-center gap-1.5 text-[14px]">
      <ProductDialogButton key={productId} productId={productId} className="h-6 max-w-full truncate font-semibold text-foreground hover:underline">
        {name}
      </ProductDialogButton>
      <div className={`${PILL} items-center gap-2 p-1`}>
        <div role="group" aria-label="사이즈" className="flex min-w-0 flex-wrap items-center gap-1">
          {sizes.map(({ sizeLabel }) => (
            <button
              key={sizeLabel}
              type="button"
              aria-pressed={sizeLabel === outfit.sizeLabel}
              onClick={() => tryOn.pickSize(sizeLabel)}
              className={`h-11 min-w-11 rounded-full px-2 text-[15px] font-bold transition ${
                sizeLabel === outfit.sizeLabel ? "bg-brand text-white" : "bg-surface-muted text-brand hover:bg-brand-soft"
              }`}
            >
              {sizeLabel}
            </button>
          ))}
        </div>
        {colors.length > 1 && (
          <>
            {DIVIDER}
            {/* 색상이 셋 이상이면 알약이 길어지지 않게 작은 원을 두 줄로 놓는다. */}
            <div role="group" aria-label="색상" className="grid shrink-0 gap-1"
              style={{ gridTemplateColumns: `repeat(${isManyColors ? Math.ceil(colors.length / 2) : colors.length}, auto)` }}>
              {colors.map((option) => (
                <button
                  key={option.color}
                  type="button"
                  aria-label={option.color}
                  title={option.color}
                  aria-pressed={option.color === color}
                  onClick={() => tryOn.pickColor(option.color)}
                  style={{ backgroundColor: option.hex }}
                  className={`rounded-full ${isManyColors ? "size-5" : "size-8"} ${
                    option.color === color ? "border-2 border-brand shadow-[inset_0_0_0_2px_white]" : "border border-black/10"
                  }`}
                />
              ))}
            </div>
          </>
        )}
        {DIVIDER}
        <TakeOffButton />
      </div>
      {/* 안내가 생기거나 사라져도 아래가 움직이지 않게 한 줄을 늘 비워 둔다. */}
      <p role="status" className="min-h-[21px] break-keep text-center leading-[1.5] text-foreground-muted">{note}</p>
    </div>
  );
}
