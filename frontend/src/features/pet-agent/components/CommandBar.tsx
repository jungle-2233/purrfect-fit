import type { RefObject } from "react";

interface CommandBarProps {
  prompt: string;
  /** 비었을 때 보이는 글. 없으면 prompt */
  placeholder?: string;
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  onSend: () => void;
  /** 답을 기다리는 동안에만 있다. 보내기 버튼이 멈추기 버튼으로 바뀐다. */
  onStop?: () => void;
  isBusy: boolean;
}

/** 무대와 대화 화면이 함께 쓰는 입력칸. 화면이 바뀌어도 그대로 남아 이어서 쓸 수 있다. */
export function CommandBar({ prompt, placeholder = prompt, inputRef, text, onChange, onSend, onStop, isBusy }: CommandBarProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="flex h-[68px] w-full items-center gap-2 rounded-full bg-white/60 pl-[26px] pr-2 shadow-[0_18px_40px_rgba(42,33,30,0.12)] focus-within:ring-2 focus-within:ring-brand"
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
        key={onStop ? "stop" : "send"} // 같은 버튼이면 멈추기를 누른 클릭이 곧바로 전송으로 이어진다
        type={onStop ? "button" : "submit"}
        aria-label={onStop ? "그만 고르기" : "전송"}
        disabled={!onStop && (isBusy || !text.trim())}
        onClick={onStop}
        className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-brand transition hover:bg-brand-hover disabled:opacity-60"
      >
        {onStop ? <span aria-hidden className="size-4 rounded-[4px] bg-white" />
          : <img src="/figma-1223/icon-arrow-up.svg" alt="" width={22} height={22} />}
      </button>
    </form>
  );
}
