"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

type Question = { message: string; okLabel: string; answer: (isOk: boolean) => void };

/** 저장하기 전에 한 번 묻는 창. confirm은 보호자가 고를 때까지 기다린다. dialog는 화면에 넣어 둔다. */
export function useConfirm() {
  const [question, setQuestion] = useState<Question | null>(null);

  function confirm(message: string, okLabel: string): Promise<boolean> {
    return new Promise((resolve) => {
      setQuestion({
        message,
        okLabel,
        answer: (isOk) => {
          setQuestion(null);
          resolve(isOk);
        },
      });
    });
  }

  return { confirm, dialog: question && <ConfirmDialog {...question} /> };
}

function ConfirmDialog({ message, okLabel, answer }: Question) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        answer(false);
      }}
      className="m-auto w-[min(400px,92vw)] rounded-[20px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40"
    >
      <div className="p-5 sm:p-6">
        <h2 id={title} className="mb-6 text-center text-[17px] leading-7 font-bold break-keep">{message}</h2>
        <div className="grid grid-cols-2 gap-3 font-bold">
          <button type="button" onClick={() => answer(false)} className="cursor-pointer rounded-2xl border border-brand py-3 text-brand hover:bg-surface">
            취소
          </button>
          <button type="button" onClick={() => answer(true)} className="cursor-pointer rounded-2xl bg-brand py-3 text-white hover:bg-brand-hover">
            {okLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
