import { useEffect, useRef, useState } from "react";
import type { useTryOn } from "./useTryOn";

const BIG_UP_TO = 5; // 여섯 개부터는 작은 원이라야 좁은 휴대폰에서도 여덟 개가 한 줄에 들어간다

/** 고른 색만 보이다가 누르면 알약 위에 모든 색상이 펼쳐지는 버튼. 여러 색을 입혀 보도록 색을 골라도 닫지 않는다. */
export function ColorMenu({ tryOn: { colors, color, pickColor } }: { tryOn: ReturnType<typeof useTryOn> }) {
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  return (
    <div
      ref={box}
      className="shrink-0"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !isOpen) return;
        setIsOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={`색상 ${color}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className={`flex h-11 items-center gap-1.5 rounded-full px-2 font-semibold text-foreground transition hover:bg-white/70 ${isOpen ? "bg-white/70" : ""}`}
      >
        <span aria-hidden className="size-6 rounded-full border border-black/10" style={{ backgroundColor: colors.find((option) => option.color === color)?.hex }} />
        <span className="max-w-[60px] truncate">{color}</span>
        <span aria-hidden className={`text-[10px] text-foreground-muted ${isOpen ? "rotate-180" : ""}`}>▼</span>
      </button>
      {isOpen && (
        <div
          role="group"
          aria-label="색상"
          className={`shadow-pawfit-sm absolute bottom-full left-1/2 z-20 mb-2 flex w-max max-w-[min(328px,calc(100vw-32px))] -translate-x-1/2 flex-wrap justify-center rounded-[28px] bg-white/75 backdrop-blur-md px-3.5 py-2.5 ${
            colors.length > BIG_UP_TO ? "gap-1.5" : "gap-2"
          }`}
        >
          {colors.map((option) => (
            <button
              key={option.color}
              type="button"
              aria-label={option.color}
              title={option.color}
              aria-pressed={option.color === color}
              onClick={() => pickColor(option.color)}
              style={{ backgroundColor: option.hex }}
              className={`rounded-full ${colors.length > BIG_UP_TO ? "size-7" : "size-9"} ${
                option.color === color ? "border-2 border-brand shadow-[inset_0_0_0_2px_white]" : "border border-black/10"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
