import type { RefObject } from "react";

interface CommandBarProps {
  prompt: string;
  /** 비었을 때 보이는 글. 없으면 prompt */
  placeholder?: string;
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  onSend: () => void;
  isBusy: boolean;
}

/** 무대와 대화 화면이 함께 쓰는 입력칸. 화면이 바뀌어도 그대로 남아 이어서 쓸 수 있다. */
export function CommandBar({ prompt, placeholder = prompt, inputRef, text, onChange, onSend, isBusy }: CommandBarProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="flex h-[68px] w-full items-center gap-2 rounded-full bg-white pl-[26px] pr-2 shadow-[0_18px_40px_rgba(42,33,30,0.12)] focus-within:ring-2 focus-within:ring-brand"
    >
      <input
        ref={inputRef}
        type="text"
        aria-label={prompt}
        placeholder={placeholder}
        value={text}
        maxLength={500}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-ellipsis text-[16px] text-foreground outline-none sm:text-[17px] placeholder:text-foreground-muted"
      />
      <button
        type="submit"
        aria-label="전송"
        disabled={isBusy || !text.trim()}
        className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-brand transition hover:bg-brand-hover disabled:opacity-60"
      >
        <img src="/figma-1223/icon-arrow-up.svg" alt="" width={22} height={22} />
      </button>
    </form>
  );
}
