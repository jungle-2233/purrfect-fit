"use client";

import { useEffect, useRef } from "react";

interface Props {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function SellerOrderConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="order-confirm-title"
      onClose={onClose}
      className="m-auto w-[min(420px,92vw)] rounded-2xl bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-xs"
    >
      <h2 id="order-confirm-title" className="text-base font-bold text-foreground">
        {title}
      </h2>
      <p className="mt-2 text-xs leading-5 whitespace-pre-line text-(--sub)">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="h-9 cursor-pointer rounded-lg border border-(--line) bg-white px-4 text-xs font-bold text-(--sub) hover:border-(--brand)"
        >
          취소
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            ref.current?.close();
          }}
          className="h-9 cursor-pointer rounded-lg bg-(--brand) px-4 text-xs font-bold text-white hover:bg-brand-hover"
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
