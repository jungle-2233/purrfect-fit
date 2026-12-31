"use client";

import { useState, type ReactNode } from "react";
import { ALL, filterPosts } from "../text";
import type { Post } from "../types";
import { Icon } from "./icons";
import { cardStyle, chipStyle, mainButton } from "./styles";

type Props<T> = {
  title: string;
  intro: string;
  placeholder: string;
  askLabel: string;
  topics: string[];
  posts: T[] | null;
  isFailed: boolean;
  renderPost: (post: T) => ReactNode;
  renderForm: (firstTitle: string, close: () => void) => ReactNode;
  aside: ReactNode;
};

/** 질문, 건강·케어, 상담이 함께 쓰는 틀: 찾기, 쓰기, 주제, 목록과 오른쪽 칸 */
export function Board<T extends Post>({ title, intro, placeholder, askLabel, topics, posts, isFailed, renderPost, renderForm, aside }: Props<T>) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState(ALL);
  const [isAsking, setIsAsking] = useState(false);
  const shown = posts && filterPosts(posts, topic, query);

  function close() {
    setIsAsking(false);
    setQuery("");
    setTopic(ALL);
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <section aria-label={title} className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div className={`md:p-7 ${cardStyle}`}>
          <h1 className="text-[24px] font-bold">{title}</h1>
          <p className="mt-0.5 text-[15px] text-foreground-muted">{intro}</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <label className="flex min-h-12 min-w-0 flex-[1_1_220px] items-center gap-2.5 rounded-xl border-2 border-brand px-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand">
              <Icon name="search" className="size-5 shrink-0" />
              <span className="sr-only">글 찾기</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={placeholder}
                className="w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-foreground-muted" />
            </label>
            <button type="button" aria-expanded={isAsking} onClick={() => setIsAsking(true)} className={`max-sm:w-full ${mainButton}`}>{askLabel}</button>
          </div>
          {isAsking && <div className="mt-4">{renderForm(query, close)}</div>}
          <div role="group" aria-label="주제" className="mt-4 flex flex-wrap gap-2">
            {[ALL, ...topics].map((name) => (
              <button key={name} type="button" aria-pressed={topic === name} onClick={() => setTopic(name)} className={chipStyle}>{name}</button>
            ))}
          </div>
        </div>
        {isFailed && <p role="alert" className="py-8 text-center text-[15px]">글을 불러오지 못했어요. 새로고침해 주세요.</p>}
        {!isFailed && !shown && <p className="py-8 text-center text-[15px] text-foreground-muted">글을 불러오는 중이에요.</p>}
        {shown && (shown.length > 0
          ? <ul className="flex flex-col gap-3.5">{shown.map(renderPost)}</ul>
          : <p className={`py-8 text-center text-[15px] text-foreground-muted ${cardStyle}`}>찾는 글이 아직 없어요. 처음으로 물어보세요.</p>)}
      </section>
      <aside aria-label={`${title} 도움말`} className="flex flex-col gap-6 lg:w-[300px] lg:shrink-0">{aside}</aside>
    </div>
  );
}
