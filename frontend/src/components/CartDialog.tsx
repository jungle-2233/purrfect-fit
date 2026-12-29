"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { CartLine } from "@/entities/cart/types";
import { CartAddedNotice } from "./CartAddedNotice";

const historyChange = "cart-dialog-history-change";
const historyMarker = "pawfitCartDialog";
/** 담은 상품을 읽고 "보기"를 누를 수 있는 시간 */
const ADDED_MS = 5000;

function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(historyChange, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(historyChange, notify);
  };
}

function isCartEntry() {
  return window.history.state?.[historyMarker] === true;
}

const CartDialogContext = createContext<{
  open: () => void;
  close: () => void;
  navigateFromCart: (href: string) => void;
  /** 장바구니에 담은 뒤, 담은 상품으로 부르면 "담았어요" 카드가 잠깐 뜬다. */
  showAdded: (lines: CartLine[]) => void;
  hideAdded: () => void;
} | null>(null);

export function useCartDialog() {
  const dialog = useContext(CartDialogContext);
  if (!dialog) throw new Error("CartDialog가 필요합니다.");
  return dialog;
}

export function CartDialog({ children, content }: { children: ReactNode; content: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const router = useRouter();
  const isOnStage = usePathname().startsWith("/pet-agent"); // 배경색이 바뀌는 화면. 다른 화면은 사진이 얼룩져 비쳐서 불투명하게 둔다
  const visible = useSyncExternalStore(subscribe, isCartEntry, () => false);
  // 이어서 담으면 시간을 처음부터 다시 재도록 매번 새 객체로 둔다.
  const [added, setAdded] = useState<{ lines: CartLine[] } | null>(null);
  const showAdded = useCallback((lines: CartLine[]) => setAdded({ lines }), []);
  const hideAdded = useCallback(() => setAdded(null), []);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(hideAdded, ADDED_MS);
    return () => window.clearTimeout(timer);
  }, [added, hideAdded]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!visible) {
      closing.current = false;
      dialog.close();
    } else if (!dialog.open) {
      dialog.showModal();
    }
  }, [visible]);

  function open() {
    hideAdded();
    if (isCartEntry()) return;
    window.history.pushState({ [historyMarker]: true }, "");
    window.dispatchEvent(new Event(historyChange));
  }

  function close() {
    if (!isCartEntry() || closing.current) return;
    closing.current = true;
    window.history.back();
  }

  function navigateFromCart(href: string) {
    if (!isCartEntry()) {
      router.push(href);
      return;
    }
    if (new URL(href, window.location.href).href === window.location.href) {
      close();
      return;
    }
    if (closing.current) return;
    // 모달 전용 기록을 이동할 페이지로 교체해 뒤로 가면 모달을 열었던 화면으로 돌아간다.
    window.history.replaceState(null, "");
    window.dispatchEvent(new Event(historyChange));
    router.replace(href);
  }

  return (
    <CartDialogContext.Provider value={{ open, close, navigateFromCart, showAdded, hideAdded }}>
      {children}
      {/* 화면 읽기 프로그램이 새 알림을 읽도록 자리를 늘 남겨 둔다. */}
      <p role="status" className="sr-only">{added && "장바구니에 담았어요"}</p>
      {added && <CartAddedNotice added={added.lines} onOpenCart={open} />}
      <dialog ref={ref} aria-label="장바구니" onCancel={event => {
        event.preventDefault();
        close();
      }}
        onClick={event => {
          if (event.target === event.currentTarget) close();
        }}
        className={`m-auto max-h-[92dvh] w-[min(1080px,96vw)] has-[[data-compact]]:w-[min(360px,92vw)] max-w-none overflow-y-auto overscroll-contain [scrollbar-color:var(--brand-soft)_transparent] [scrollbar-width:thin] rounded-[32px] text-foreground shadow-[0_24px_50px_rgba(74,47,39,0.14)] ${
          isOnStage ? "bg-white/60 backdrop-blur-[80px] backdrop:bg-brand/5 backdrop:backdrop-blur-xl" : "bg-personalized backdrop:bg-personalized/55 backdrop:backdrop-blur-md"}`}>
        {visible && content}
      </dialog>
    </CartDialogContext.Provider>
  );
}
