"use client";

import { useEffect, useRef, useState } from "react";

/** 글의 ⋯ 메뉴. 내 글이면 삭제, 남의 글이면 신고가 들어간다. Esc를 누르거나 바깥을 누르면 닫힌다. */
export function PostMenu({ petName, label, onPick }: { petName: string; label: string; onPick: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      menu.current?.querySelector("button")?.focus();
      setIsOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen]);

  return (
    <div ref={menu} className="relative shrink-0">
      <button type="button" aria-label={`${petName} 글 메뉴`} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
        className="grid size-11 cursor-pointer place-items-center rounded-full text-brand hover:bg-surface">
        <svg viewBox="0 0 24 24" className="size-6" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {isOpen && (
        <div className="shadow-pawfit absolute top-full right-0 z-10 w-36 rounded-2xl border border-surface-border bg-white p-1.5">
          <button type="button" onClick={() => { setIsOpen(false); onPick(); }}
            className="min-h-11 w-full cursor-pointer rounded-lg px-3 text-left text-[15px] font-medium hover:bg-surface-muted">
            {label}
          </button>
        </div>
      )}
    </div>
  );
}
