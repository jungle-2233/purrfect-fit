"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Options = {
  /** 질문 아래에 적는 설명 */
  detail?: string;
  cancelLabel?: string;
  icon?: ReactNode;
  /** 지우는 것처럼 되돌릴 수 없는 일이면 빨갛게 보여 준다. */
  isDanger?: boolean;
};

type Question = Options & { message: string; okLabel: string; answer: (isOk: boolean) => void };

/** 저장하기 전에 한 번 묻는 창. confirm은 보호자가 고를 때까지 기다린다. dialog는 화면에 넣어 둔다. */
export function useConfirm() {
  const [question, setQuestion] = useState<Question | null>(null);

  function confirm(message: string, okLabel: string, options?: Options): Promise<boolean> {
    return new Promise((resolve) => {
      setQuestion({
        ...options,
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

function ConfirmDialog({ message, okLabel, answer, detail, cancelLabel = "취소", icon = "?", isDanger }: Question) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      aria-describedby={detail ? description : undefined}
      onCancel={(event) => {
        event.preventDefault();
        answer(false);
      }}
      className="m-auto w-[min(400px,92vw)] rounded-[30px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40"
    >
      <div className="px-6 pt-7 pb-6 text-center break-keep">
        <span aria-hidden className={`mx-auto grid size-11 place-items-center rounded-full text-[22px] font-bold ${isDanger ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand"}`}>{icon}</span>
        <h2 id={title} className="mt-3.5 text-[20px] leading-[1.4] font-bold tracking-[-0.02em]">{message}</h2>
        {detail && <p id={description} className="mt-1 text-[15px] leading-[1.5] text-foreground-muted">{detail}</p>}
        <div className="mt-5 grid grid-cols-2 gap-2 text-[16px] font-bold">
          <button type="button" onClick={() => answer(false)} className="min-h-[52px] rounded-full bg-surface-muted px-3 text-brand hover:bg-brand-soft">
            {cancelLabel}
          </button>
          <button type="button" onClick={() => answer(true)} className={`min-h-[52px] rounded-full px-3 text-white ${isDanger ? "bg-danger hover:opacity-90" : "bg-brand hover:bg-brand-hover"}`}>
            {okLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
