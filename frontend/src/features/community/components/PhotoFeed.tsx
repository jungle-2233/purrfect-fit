"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useConfirm } from "@/components/useConfirm";
import { toastAction, useToast } from "@/components/useToast";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { addPhotoPost, deletePhotoPost, fetchPhotoPosts, reportPhotoPost, setReaction } from "../api";
import { useList } from "../hooks/useList";
import { react } from "../text";
import type { PhotoPost, Reaction } from "../types";
import { PhotoAside } from "./PhotoAside";
import { PhotoCard } from "./PhotoCard";
import { PhotoForm } from "./PhotoForm";
import { cardStyle, mainButton } from "./styles";
import { WriterGate } from "./WriterGate";

/** 자유: 몸무게가 비슷한 아이의 사진을 먼저 보여 주는 피드 */
export function PhotoFeed() {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const { items, isFailed, setItems } = useList(useCallback(() => fetchPhotoPosts(dog), [dog]));
  const [isWriting, setIsWriting] = useState(false);
  const [isSavedOnly, setIsSavedOnly] = useState(false);
  const { toast, showToast } = useToast();
  const { confirm, dialog } = useConfirm();
  const shown = isSavedOnly ? items?.filter(({ isSaved }) => isSaved) : items;

  /** 로그인하지 않았으면 안내하고 false를 돌려준다. */
  function canAct() {
    if (profile.status !== "ready" || !profile.needsLogin) return true;
    showToast("로그인하면 쓸 수 있어요.", { action: <Link href="/login?next=/community" className={toastAction}>로그인하기</Link> });
    return false;
  }

  const replace = (postId: string, change: (post: PhotoPost) => PhotoPost) =>
    setItems((posts) => posts && posts.map((post) => (post.postId === postId ? change(post) : post)));
  const drop = (postId: string) => setItems((posts) => posts && posts.filter((post) => post.postId !== postId));

  async function onReact({ postId }: PhotoPost, kind: Reaction, isOn: boolean) {
    if (!canAct()) return;
    replace(postId, (post) => react(post, kind, isOn));
    try {
      await setReaction(postId, kind, isOn);
    } catch (error) {
      console.error("좋아요나 저장을 바꾸지 못했어요.", error);
      replace(postId, (post) => react(post, kind, !isOn));
      showToast("저장하지 못했어요. 다시 눌러 주세요.", { tone: "failed" });
    }
  }

  async function onDelete({ postId }: PhotoPost) {
    if (!(await confirm("이 글을 지울까요?", "지우기", { detail: "지우면 되돌릴 수 없어요.", isDanger: true }))) return;
    try {
      await deletePhotoPost(postId);
      drop(postId);
      showToast("글을 지웠어요.");
    } catch (error) {
      console.error("사진 글을 지우지 못했어요.", error);
      showToast("글을 지우지 못했어요. 다시 시도해 주세요.", { tone: "failed" });
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <section aria-label="자유" className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div className={`md:p-7 ${cardStyle}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[24px] font-bold">자유</h1>
              <p className="mt-0.5 text-[15px] text-foreground-muted">몸무게가 비슷한 아이의 사진을 먼저 보여 드려요.</p>
            </div>
            <button type="button" aria-expanded={isWriting} onClick={() => setIsWriting(true)} className={`max-sm:w-full ${mainButton}`}>사진 올리기</button>
          </div>
          {isWriting && (
            <div className="mt-4">
              <WriterGate profile={profile}>
                {(writer) => (
                  <PhotoForm onClose={() => setIsWriting(false)}
                    onSave={async (imageUrls, content) => {
                      const added = await addPhotoPost(imageUrls, content, writer);
                      setItems((posts) => [added, ...(posts ?? [])]);
                      setIsSavedOnly(false);
                    }} />
                )}
              </WriterGate>
            </div>
          )}
        </div>
        {isFailed && <p role="alert" className="py-8 text-center text-[15px]">사진을 불러오지 못했어요. 새로고침해 주세요.</p>}
        {!isFailed && !shown && <p className="py-8 text-center text-[15px] text-foreground-muted">사진을 불러오는 중이에요.</p>}
        {shown?.length === 0 && (
          <p className={`py-8 text-center text-[15px] text-foreground-muted ${cardStyle}`}>{isSavedOnly ? "아직 저장한 사진이 없어요." : "아직 올라온 사진이 없어요."}</p>
        )}
        {shown?.map((post) => (
          <PhotoCard key={post.postId} post={post} dog={dog} canAct={canAct}
            onReact={(kind, isOn) => void onReact(post, kind, isOn)} onDelete={() => void onDelete(post)}
            onReport={async (reason) => {
              await reportPhotoPost(post.postId, reason);
              drop(post.postId);
              showToast("신고했어요.", { detail: "이 글은 이제 보이지 않아요." });
            }} />
        ))}
      </section>
      {dog && items && <PhotoAside dog={dog} posts={items} isSavedOnly={isSavedOnly} onToggleSaved={() => setIsSavedOnly(!isSavedOnly)} />}
      {toast}
      {dialog}
    </div>
  );
}
