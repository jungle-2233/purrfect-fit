"use client";

import { useState, type ReactNode } from "react";

type Props = {
  label: string;
  button: ReactNode;
  children: (close: () => void) => ReactNode;
  onOpen?: () => void;
  panelClass?: string;
  panelRef?: (node: HTMLDivElement | null) => void | (() => void);
};

/** 헤더 버튼을 누르면 아래에 열리는 작은 메뉴. 다시 누르거나 Esc, 바깥을 누르면 닫힌다. */
export function HeaderMenu({ label, button, children, onOpen, panelClass = "right-0 w-48", panelRef }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);

  return (
    <div
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={isOpen}
        onClick={() => {
          if (!isOpen) onOpen?.();
          setIsOpen(!isOpen);
        }}
        className="flex max-w-full cursor-pointer items-center gap-1.5 py-1 hover:opacity-80"
      >
        {button}
      </button>
      {isOpen && (
        <div ref={panelRef} className={`shadow-pawfit absolute top-full z-40 mt-2 rounded-2xl border border-surface-border bg-white p-2 text-xs font-medium ${panelClass}`}>
          {children(close)}
        </div>
      )}
    </div>
  );
}
