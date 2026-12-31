"use client";

import Link from "next/link";
import { useState } from "react";

/** 사진을 올리러 가거나, 쓴 말로 피드의 글을 찾는 입력칸 */
export function AskBar({ onSearch }: { onSearch: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="mx-auto w-full max-w-[760px]">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          onSearch(text.trim());
          setText("");
        }}
        className="flex items-center gap-2 rounded-full bg-white p-2 shadow-[0_14px_34px_rgba(74,46,39,0.14)] focus-within:ring-2 focus-within:ring-brand"
      >
        {/* 아직 만들지 않은 화면이라 미리 불러오지 않는다. 올리기(B0)를 만들면 prefetch를 지운다. */}
        <Link prefetch={false} href="/community/photos/new" aria-label="사진 올리기"
          className="inline-flex min-h-12 shrink-0 items-center rounded-full bg-surface-muted px-[18px] text-[15px] font-bold text-brand hover:bg-brand-soft">+ 사진</Link>
        <input type="text" aria-label="보고 싶은 사진 찾기" placeholder="보고 싶은 옷이나 친구를 말해 주세요" value={text} maxLength={100}
          onChange={(event) => setText(event.target.value)}
          className="min-h-12 min-w-0 flex-1 bg-transparent px-2 text-[16px] text-ellipsis outline-none placeholder:text-foreground-muted" />
        <button type="submit" aria-label="찾기" disabled={!text.trim()}
          className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-brand transition hover:bg-brand-hover disabled:cursor-default disabled:opacity-60">
          <img src="/figma-1223/icon-arrow-up.svg" alt="" width={18} height={18} />
        </button>
      </form>
      {/* 임시 문구. 상담과 정보 글 화면이 생기면 시안대로 "증상은 상담으로, 궁금한 건 정보 글로"를 붙인다. */}
      <p className="mt-2.5 text-center text-[13px] break-keep text-foreground-muted">쓴 말로 아래 소식에서 사진을 찾아 드려요.</p>
    </div>
  );
}
