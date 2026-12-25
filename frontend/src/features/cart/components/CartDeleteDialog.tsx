import { useId, useLayoutEffect, useRef } from "react";

interface Props {
  message: string;
  cancel: () => void;
  confirm: () => void;
}

export function CartDeleteDialog({ message, cancel, confirm }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={title}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) cancel();
      }}
      className="m-auto w-[min(400px,92vw)] rounded-[20px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40">
      <div className="p-5 sm:p-6">
        <h2 id={title} className="mb-6 text-center text-[clamp(15px,4.5vw,20px)] leading-7 font-black break-keep">
          {message}
        </h2>
        <div className="grid grid-cols-2 gap-3 font-bold">
          <button type="button" onClick={cancel}
            className="rounded-2xl border border-brand py-3 text-brand hover:bg-surface">취소</button>
          <button type="button" onClick={confirm}
            className="rounded-2xl bg-brand py-3 text-white hover:bg-brand-hover">삭제</button>
        </div>
      </div>
    </dialog>
  );
}
