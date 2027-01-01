"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { toastAction, useToast } from "@/components/useToast";
import type { DogProfile } from "@/entities/pet/types";
import { withParticle } from "@/lib/particle";
import { reportPost, setReaction } from "../api";
import type { useFeed } from "../hooks/useFeed";
import { useFreshPhotos } from "../hooks/useFreshPhotos";
import { useDeletePost } from "../hooks/useDeletePost";
import { scrollToId } from "../scroll";
import { react, WRITE_PATH } from "../text";
import type { FeedView, PhotoPost, Reaction } from "../types";
import { FeedBar } from "./FeedBar";
import { FeedPost } from "./FeedPost";
import { SavedGrid } from "./SavedGrid";
import { softButton } from "./styles";

export const FEED_ID = "community-feed";

type Props = { feed: ReturnType<typeof useFeed>; dog: DogProfile | null; needsLogin: boolean; isFinding: boolean; onReported: (postId: string) => void };

/** 친구들 소식. 고른 조건의 글을 아래로 이어서 보여 준다. 말해서 찾은 화면(isFinding)에서는 조건이 위에 있어 제목을 뺀다. */
export function Feed({ feed, dog, needsLogin, isFinding, onReported }: Props) {
  const { view, items, hasMore, isFailed } = feed;
  const { toast, showToast, hideToast } = useToast();
  const { remove, dialog } = useDeletePost(showToast);
  const onPhotoError = useFreshPhotos(feed.refreshPhotos);
  const isSaved = view.who === "saved";
  const tabs: FeedView["who"][] = ["all", ...(dog ? ["similar" as const] : []), ...(needsLogin || isFinding ? [] : ["saved" as const])];
  const [now] = useState(() => Date.now());
  // 저장한 사진은 모아 보다가 누르면 글로 열린다. 상품을 보고 돌아왔으면 글을 보던 중이다.
  const [isGrid, setIsGrid] = useState(!feed.isReturned);

  function pick(filter: Pick<FeedView, "who" | "sort">) {
    hideToast();
    if (filter.who !== view.who) setIsGrid(true);
    void feed.change(filter);
  }

  function open(postId: string) {
    setIsGrid(false);
    requestAnimationFrame(() => scrollToId(postId));
  }

  function showSaved() {
    pick({ who: "saved", sort: "latest" });
    scrollToId(FEED_ID);
  }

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
    if (kind !== "save") return;
    if (isSaved && !isOn) feed.drop(postId);
    if (isOn) showToast("저장했어요.", { action: !isFinding && <button type="button" onClick={showSaved} className={`cursor-pointer ${toastAction}`}>모아 보기</button> });
    else showToast("저장한 사진에서 뺐어요.");
  }

  return (
    <section id={FEED_ID} aria-label={isFinding ? "찾은 글" : "친구들 소식"} className={`mx-auto w-full max-w-[500px] scroll-mt-4 ${isFinding ? "mt-2" : "mt-8"}`}>
      {!isFinding && <h2 className="mb-1 text-[22px] font-bold tracking-[-0.02em]">친구들 소식</h2>}
      <FeedBar view={view} tabs={tabs} onChange={pick} />
      {view.who === "similar" && dog && <p className="mt-3 text-[14px] break-keep text-foreground-muted">{withParticle(dog.name, "과", "와")} 견종이 같거나 몸무게가 비슷한 친구예요. 둘 중 하나만 맞아도 보여 줘요.</p>}
      {isSaved && !isGrid && (
        <button type="button" onClick={() => setIsGrid(true)} className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-brand hover:underline">‹ 모아 보기</button>
      )}
      {/* 글이 적어도 이 칸까지 내려올 수 있게 높이를 남긴다 */}
      <div onErrorCapture={onPhotoError} className={`mt-[18px] flex flex-col gap-5 ${isFinding ? "" : "min-h-[70vh]"}`}>
        {isSaved && isGrid ? items && <SavedGrid posts={items} onOpen={open} /> : items?.map((post) => (
          <FeedPost key={post.postId} post={post} dog={dog} now={now} canAct={canAct} onLeave={() => feed.leave(post.postId)}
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
        ) : items.length === 0 && view.who === "all" && !isFinding ? (
          <Note text="아직 올라온 글이 없어요. 첫 사진을 올려 주세요."><Link href={WRITE_PATH} scroll={false} className={softButton}>사진 올리기</Link></Note>
        ) : (
          <Note text={items.length > 0 ? "모두 봤어요." : view.who === "similar" && !isFinding ? "아직 비슷한 친구의 글이 없어요." : isSaved ? "아직 저장한 사진이 없어요. 사진 아래 책갈피를 누르면 여기에 모여요." : "찾는 글이 아직 없어요. 다른 말로 찾아보세요."} />
        )}
      </div>
      {dialog}
      {toast}
    </section>
  );
}

function Note({ text, role = "status", children }: { text: string; role?: "status" | "alert"; children?: ReactNode }) {
  return <div role={role} className="flex w-full flex-col items-center gap-3 py-8 text-center text-[15px] text-foreground-muted">{text}{children}</div>;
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
  return <div ref={mark} className="w-full"><Note text="다음 글을 불러오는 중이에요." /></div>;
}
