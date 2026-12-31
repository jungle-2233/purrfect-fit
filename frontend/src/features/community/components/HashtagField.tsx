"use client";

import { useId, useState } from "react";
import { addHashtags, HASHTAG_MAX } from "../text";

type Props = { tags: string[]; suggested: string[]; onChange: (tags: string[]) => void };

/** 해시태그를 직접 쓰거나 추천에서 골라 넣는 칸 */
export function HashtagField({ tags, suggested, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const isFull = tags.length >= HASHTAG_MAX;

  function add(words: string) {
    onChange(addHashtags(tags, words));
    setText("");
  }

  return (
    <div className="border-b border-surface-border px-6 py-3.5">
      <label htmlFor={id} className="flex flex-wrap items-center gap-x-2">
        <b className="text-[14px]">해시태그</b>
        <span className="text-[13px] text-foreground-muted">직접 쓰거나 추천을 눌러 넣어요</span>
      </label>
      <div className="mt-2 flex min-h-11 flex-wrap items-center gap-1.5 rounded-[22px] border border-brand/25 px-2 py-1 focus-within:ring-2 focus-within:ring-brand">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex h-8 max-w-full items-center rounded-full bg-surface-muted pr-0.5 pl-3 text-[14px] font-bold text-brand">
            <span className="truncate">#{tag}</span>
            <button type="button" aria-label={`#${tag} 빼기`} onClick={() => onChange(tags.filter((other) => other !== tag))}
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-brand-soft">
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </span>
        ))}
        <input id={id} value={text} maxLength={100} disabled={isFull} placeholder={isFull ? `${HASHTAG_MAX}개까지 넣을 수 있어요` : "#태그 입력"}
          onChange={({ target, nativeEvent }) => {
            const isTyping = (nativeEvent as InputEvent).isComposing; // 한글을 만드는 중에 값을 바꾸면 글자가 겹친다
            if (!isTyping && /[\s,]/.test(target.value)) add(target.value);
            else setText(target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add(text);
          }}
          onBlur={() => text && add(text)}
          className="min-h-9 min-w-[100px] flex-1 bg-transparent px-1 text-[16px] outline-none placeholder:text-foreground-muted lg:text-[14px]" />
      </div>
      {!isFull && suggested.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {/* 임시 프론트 추천. AI 추천 API가 생기면 바꾸고, 아래 문구도 시안대로 "글과 사진을 보고 골랐어요"로 고친다. */}
          <span className="rounded-xl bg-brand px-2.5 py-[3px] text-[12px] font-bold text-white">AI 추천</span>
          {suggested.map((tag) => (
            <button key={tag} type="button" aria-label={`#${tag} 추가`} onClick={() => onChange(addHashtags(tags, tag))}
              className="min-h-10 cursor-pointer rounded-full border border-dashed border-brand/25 bg-surface/40 px-3.5 text-[14px] font-bold text-brand hover:bg-surface">+ #{tag}</button>
          ))}
          <span className="text-[12px] text-foreground-muted">추천 예시 · 글과 상품, 견종을 보고 골랐어요</span>
        </div>
      )}
    </div>
  );
}
