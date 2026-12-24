"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const CartDialogContext = createContext<{ open: () => void; close: () => void } | null>(null);

export function useCartDialog() {
  const dialog = useContext(CartDialogContext);
  if (!dialog) throw new Error("CartDialog가 필요합니다.");
  return dialog;
}

export function CartDialog({ children, content }: { children: ReactNode; content: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!visible || !dialog) return;

    dialog.showModal();
    const closeOnHistoryNavigation = () => dialog.close();
    window.addEventListener("popstate", closeOnHistoryNavigation);
    return () => window.removeEventListener("popstate", closeOnHistoryNavigation);
  }, [visible]);

  function close() {
    ref.current?.close();
  }

  return (
    <CartDialogContext.Provider value={{ open: () => setVisible(true), close }}>
      {children}
      <dialog ref={ref} aria-label="장바구니" onClose={() => setVisible(false)}
        onClick={event => {
          if (event.target === event.currentTarget) close();
        }}
        className="m-auto max-h-[92dvh] w-[min(1160px,96vw)] max-w-none overflow-y-auto overscroll-contain rounded-[20px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40 backdrop:backdrop-blur-md">
        {visible && content}
      </dialog>
    </CartDialogContext.Provider>
  );
}
