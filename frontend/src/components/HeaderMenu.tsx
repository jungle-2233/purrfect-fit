"use client";

import { useState, type ReactNode } from "react";

/** opensRight: 휴대폰에서 버튼이 화면 왼쪽에 있을 때 메뉴가 잘리지 않게 오른쪽으로 편다. */
type Props = { label: string; button: ReactNode; opensRight?: boolean; children: (close: () => void) => ReactNode };

/** 헤더 버튼을 누르면 아래에 열리는 작은 메뉴. 다시 누르거나 Esc, 바깥을 누르면 닫힌다. */
export function HeaderMenu({ label, button, opensRight = false, children }: Props) {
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
        onClick={() => setIsOpen(!isOpen)}
        className="flex max-w-full cursor-pointer items-center gap-1.5 py-1 hover:opacity-80"
      >
        {button}
      </button>
      {isOpen && (
        <div className={`shadow-pawfit absolute top-full right-0 z-40 mt-2 w-48 rounded-2xl border border-surface-border bg-white p-2 text-xs font-medium ${opensRight ? "max-md:right-auto max-md:left-0" : ""}`}>
          {children(close)}
        </div>
      )}
    </div>
  );
}
