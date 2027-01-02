"use client";

import Link from "next/link";
import { type Ref, useState } from "react";
import { TALK_WIDTH } from "./styles";

type Props = {
  label: string;
  placeholder: string;
  /** 입력칸 아래 안내 */
  note?: string;
  maxLength: number;
  isDisabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** 사진을 올리는 주소. 주면 앞에 사진 버튼을 둔다. */
  photoHref?: string;
  /** 상담 중에는 아래 대화와 안내를 합친 폭에 맞춘다. */
  isWide?: boolean;
  /** false를 돌려주면 보내지 못한 것이라 쓴 말을 남긴다. */
  onSend: (text: string) => void | Promise<boolean>;
};

/** 말하는 입력칸. 홈에서는 사진을 찾고, 상담 중에는 증상을 적는다. */
export function AskBar({ label, placeholder, note, maxLength, isDisabled, inputRef, photoHref, isWide, onSend }: Props) {
  const [text, setText] = useState("");
  return (
    <div className={`mx-auto w-full ${isWide ? TALK_WIDTH : "max-w-[760px]"}`}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!text.trim() || isDisabled) return;
          if ((await onSend(text.trim())) !== false) setText("");
        }}
        className="flex items-center gap-2 rounded-full bg-white p-2 shadow-[0_14px_34px_rgba(74,46,39,0.14)] focus-within:ring-2 focus-within:ring-brand"
      >
        {photoHref && (
          <Link href={photoHref} scroll={false} aria-label="사진 올리기"
            className="inline-flex min-h-12 shrink-0 items-center rounded-full bg-surface-muted px-[18px] text-[15px] font-bold text-brand hover:bg-brand-soft">+ 사진</Link>
        )}
        <input ref={inputRef} type="text" aria-label={label} placeholder={placeholder} value={text} maxLength={maxLength} disabled={isDisabled}
          onChange={(event) => setText(event.target.value)}
          className={`min-h-12 min-w-0 flex-1 bg-transparent pr-2 text-[16px] text-ellipsis outline-none placeholder:text-foreground-muted ${photoHref ? "pl-2" : "pl-5"}`} />
        <button type="submit" aria-label="보내기" disabled={!text.trim() || isDisabled}
          className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-brand transition hover:bg-brand-hover disabled:cursor-default disabled:opacity-60">
          <img src="/figma-1223/icon-arrow-up.svg" alt="" width={18} height={18} />
        </button>
      </form>
      <p role="status" className="mt-2.5 empty:hidden text-center text-[13px] break-keep text-foreground-muted">{note}</p>
    </div>
  );
}
