"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { toastAction, useToast } from "@/components/useToast";
import type { DogProfile } from "@/entities/pet/types";
import { withParticle } from "@/lib/particle";
import { reportPost, setReaction } from "../api";
import type { useFeed } from "../hooks/useFeed";
import { useFreshPhotos } from "../hooks/useFreshPhotos";
import { useDeletePost } from "../hooks/useDeletePost";
import { react, WRITE_PATH } from "../text";
import type { FeedView, PhotoPost, Reaction } from "../types";
import { FeedPost } from "./FeedPost";
import { softButton } from "./styles";

export const FEED_ID = "community-feed";

type Props = { feed: ReturnType<typeof useFeed>; dog: DogProfile | null; needsLogin: boolean; onReported: (postId: string) => void };

/** 친구들 소식. 고른 조건의 글을 아래로 이어서 보여 준다. */
export function Feed({ feed, dog, needsLogin, onReported }: Props) {
  const { view, items, hasMore, isFailed } = feed;
  const { toast, showToast } = useToast();
  const { remove, dialog } = useDeletePost(showToast);
  const onPhotoError = useFreshPhotos(feed.refreshPhotos);
  const people: [FeedView["who"], string][] = [["all", "모든 친구"]];
  if (dog) people.push(["similar", "비슷한 친구"]);
  if (!needsLogin) people.push(["saved", "저장한 사진"]);

  /** 로그인하지 않았으면 안내하고 false를 돌려준다. */
  function canAct() {
    if (!needsLogin) return true;
    showToast("로그인하면 쓸 수 있어요.", { action: <Link href="/login?next=/community" className={toastAction}>로그인하기</Link> });
    return false;
  }

  async function onReact({ postId }: PhotoPost, kind: Reaction, isOn: boolean) {
    if (!canAct()) return;
    feed.replace(postId, (post) => react(post, kind, isOn));
    try {
      await setReaction(postId, kind, isOn);
    } catch (error) {
      console.error("좋아요나 저장을 바꾸지 못했어요.", error);
      feed.replace(postId, (post) => react(post, kind, !isOn));
      showToast("저장하지 못했어요. 다시 눌러 주세요.", { tone: "failed" });
      return;
    }
    if (kind === "save" && !isOn && view.who === "saved") {
      feed.drop(postId);
      showToast("저장한 사진에서 뺐어요.");
    }
  }

  return (
    <section id={FEED_ID} aria-label="친구들 소식" className="mx-auto mt-8 w-full max-w-[1060px] lg:mt-[178px] scroll-mt-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="flex-[1_1_240px] text-[20px] font-bold tracking-[-0.02em]">{dog ? `${dog.name} 친구들 소식` : "친구들 소식"}</h2>
        {people.length > 1 && <Pick label="볼 친구" value={view.who} options={people} onPick={(who) => void feed.change({ who })} />}
        <Pick label="정렬" value={view.sort} options={[["latest", "최신순"], ["popular", "인기순"]]} onPick={(sort) => void feed.change({ sort })} />
      </div>
      {dog && <p className="mt-2 text-[13px] break-keep text-foreground-muted">비슷한 친구는 {withParticle(dog.name, "과", "와")} 견종이 같거나 몸무게가 비슷한 친구예요.</p>}
      {view.query && (
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <p className="min-w-0 text-[15px] font-bold break-words">‘{view.query}’ 찾은 글</p>
          <button type="button" onClick={() => void feed.change({ query: "" })} className={softButton}>조건 지우기</button>
        </div>
      )}
      {/* 글이 적어도 이 칸까지 내려올 수 있게 높이를 남긴다 */}
      <div onErrorCapture={onPhotoError} className="mt-4 flex min-h-[70vh] flex-col gap-7">
        {items?.map((post) => (
          <FeedPost key={post.postId} post={post} dog={dog} canAct={canAct} onLeave={() => feed.leave(post.postId)}
            onReact={(kind, isOn) => void onReact(post, kind, isOn)}
            onDelete={() => void remove(post.postId, () => feed.drop(post.postId))}
            onReport={async (reason) => {
              await reportPost(post.postId, reason);
              feed.drop(post.postId);
              onReported(post.postId);
              showToast("신고했어요.", { detail: "이 글은 이제 보이지 않아요." });
            }} />
        ))}
        {isFailed ? (
          <Note role="alert" text="글을 불러오지 못했어요."><button type="button" onClick={feed.more} className={softButton}>다시 불러오기</button></Note>
        ) : !items ? (
          <Note text="글을 불러오는 중이에요." />
        ) : hasMore ? (
          <More onReach={feed.more} count={items.length} />
        ) : items.length === 0 && view.who === "all" && !view.query ? (
          <Note text="아직 올라온 글이 없어요. 첫 사진을 올려 주세요."><Link href={WRITE_PATH} scroll={false} className={softButton}>사진 올리기</Link></Note>
        ) : (
          <Note text={items.length > 0 ? "모두 봤어요." : emptyText(view)} />
        )}
      </div>
      {dialog}
      {toast}
    </section>
  );
}

function emptyText({ who, query }: FeedView) {
  if (query) return "찾는 글이 아직 없어요. 다른 말로 찾아보세요.";
  if (who === "saved") return "아직 저장한 사진이 없어요.";
  return "아직 비슷한 친구의 글이 없어요.";
}

function Note({ text, role = "status", children }: { text: string; role?: "status" | "alert"; children?: ReactNode }) {
  return <div role={role} className="flex flex-col items-center gap-3 py-8 text-center text-[15px] text-foreground-muted">{text}{children}</div>;
}

/** 화면에 가까워지면 다음 글을 부른다. 글이 늘어도 아직 보이면 또 불러야 해서 count가 바뀔 때마다 다시 본다. */
function More({ onReach, count }: { onReach: () => void; count: number }) {
  const mark = useRef<HTMLDivElement>(null);
  const reach = useEffectEvent(onReach);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && reach(), { rootMargin: "600px" });
    observer.observe(mark.current!);
    return () => observer.disconnect();
  }, [count]);
  return <div ref={mark}><Note text="다음 글을 불러오는 중이에요." /></div>;
}

function Pick<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (value: T) => void }) {
  return (
    <span className="relative inline-flex items-center">
      <select aria-label={label} value={value} onChange={(event) => onPick(event.target.value as T)}
        className="min-h-11 cursor-pointer appearance-none rounded-full border border-surface-border bg-white/70 pr-10 pl-[18px] text-[14px] font-bold text-brand">
        {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-3.5 size-4 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
    </span>
  );
}
