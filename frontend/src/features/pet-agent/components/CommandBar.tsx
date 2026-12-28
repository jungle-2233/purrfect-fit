import type { RefObject } from "react";

interface CommandBarProps {
  prompt: string;
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  onSend: () => void;
  isBusy: boolean;
}

/** 무대와 대화 화면이 함께 쓰는 입력칸. 화면이 바뀌어도 그대로 남아 이어서 쓸 수 있다. */
export function CommandBar({ prompt, inputRef, text, onChange, onSend, isBusy }: CommandBarProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="shadow-pawfit flex h-[60px] w-full items-center gap-2 rounded-full bg-white pl-6 pr-[7px] focus-within:ring-2 focus-within:ring-brand"
    >
      <input
        ref={inputRef}
        type="text"
        aria-label={prompt}
        placeholder={prompt}
        value={text}
        maxLength={500}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[16px] font-medium text-foreground outline-none placeholder:text-foreground-muted"
      />
      <button
        type="submit"
        aria-label="전송"
        disabled={isBusy || !text.trim()}
        className="flex size-[46px] shrink-0 items-center justify-center rounded-full bg-brand transition hover:bg-brand-hover disabled:opacity-60"
      >
        <img src="/figma-1223/icon-arrow-up.svg" alt="" width={22} height={22} />
      </button>
    </form>
  );
}
