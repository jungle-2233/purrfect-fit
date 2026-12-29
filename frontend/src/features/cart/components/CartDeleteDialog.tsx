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
      className="m-auto w-[min(400px,92vw)] rounded-[30px] bg-white/75 text-foreground backdrop-blur-2xl shadow-2xl backdrop:bg-brand/20">
      <div className="p-5 sm:p-6">
        <h2 id={title} className="mb-6 text-center text-[clamp(15px,4.5vw,20px)] leading-7 font-bold tracking-[-0.02em] break-keep">
          {message}
        </h2>
        <div className="grid grid-cols-2 gap-2 font-bold">
          <button type="button" onClick={cancel}
            className="min-h-[52px] rounded-full bg-brand/10 text-brand hover:bg-brand/15">취소</button>
          <button type="button" onClick={confirm}
            className="min-h-[52px] rounded-full bg-brand text-white hover:bg-brand-hover">삭제</button>
        </div>
      </div>
    </dialog>
  );
}
