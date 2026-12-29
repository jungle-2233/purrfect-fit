import { useEffect, useId, useRef, useState } from "react";

/** 담을 사이즈 알약. 누르면 이 상품을 추천한 이유를 아래에 띄운다. */
export function FitReason({ productName, sizeLabel, reasons }: { productName: string; sizeLabel: string; reasons: string[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    popover.current?.scrollIntoView({ block: "nearest" }); // 목록 맨 아래 카드에서는 가려진다
    const onPointerDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  return (
    <div
      ref={box}
      className="relative self-start"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !isOpen) return;
        setIsOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1 whitespace-nowrap rounded-full bg-brand-soft px-2.5 py-1 text-[12px] leading-[1.4] font-bold text-brand transition hover:opacity-80"
      >
        <span className="sr-only">{productName} </span>{sizeLabel} 사이즈
        <span className="sr-only"> 추천 이유</span>
        <svg aria-hidden viewBox="0 0 18 18" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <circle cx="9" cy="9" r="7" />
          <path d="M9 8.5v4M9 5.6v.1" />
        </svg>
      </button>
      {isOpen && (
        <div ref={popover} id={id} role="group" aria-label="추천 이유"
          className="shadow-pawfit-sm absolute top-full left-0 z-20 mt-2 w-max max-w-[220px] rounded-[16px] border border-surface-border bg-white px-3.5 py-3 text-[13px] leading-[1.6] text-foreground">
          <p className="font-bold">추천 이유</p>
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
