import type { ReactNode } from "react";
import type { useTryOn } from "./useTryOn";

type TryOn = ReturnType<typeof useTryOn>;

/** 입은 옷의 사이즈 버튼. 첫 화면의 옷 카드와 대화 화면의 강아지 아래 칸이 함께 쓴다. */
export function SizeButtons({ tryOn, className = "h-12 min-w-12" }: { tryOn: TryOn; className?: string }) {
  const { outfit } = tryOn;
  return (
    <div role="group" aria-label="사이즈" className="flex flex-wrap gap-2">
      {outfit?.item.sizes.map(({ sizeLabel }) => (
        <button
          key={sizeLabel}
          type="button"
          aria-pressed={sizeLabel === outfit.sizeLabel}
          onClick={() => tryOn.pickSize(sizeLabel)}
          className={`rounded-full px-3 text-[15px] font-bold transition ${className} ${
            sizeLabel === outfit.sizeLabel ? "bg-brand text-white" : "bg-white text-brand hover:bg-brand-soft"
          }`}
        >
          {sizeLabel}
        </button>
      ))}
    </div>
  );
}

/** 입혀 볼 색상 버튼. 색이 하나뿐이면 없다. children은 버튼 옆에 적는 안내다. */
export function ColorButtons({ tryOn, className = "size-8", children }: { tryOn: TryOn; className?: string; children?: ReactNode }) {
  if (tryOn.colors.length < 2) return null;
  return (
    <div role="group" aria-label="입혀볼 색상" className="flex flex-wrap gap-2.5">
      {tryOn.colors.map(({ color, hex }) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          title={color}
          aria-pressed={color === tryOn.color}
          onClick={() => tryOn.pickColor(color)}
          style={{ backgroundColor: hex }}
          className={`rounded-full border border-black/10 ${className} ${color === tryOn.color ? "ring-2 ring-brand ring-offset-2" : ""}`}
        />
      ))}
      {children}
    </div>
  );
}
