"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useToast } from "@/components/useToast";
import { fetchMyPosts } from "../api";
import { useFreshPhotos } from "../hooks/useFreshPhotos";
import { useDeletePost } from "../hooks/useDeletePost";
import { useList } from "../hooks/useList";
import { petFacts, WRITE_PATH } from "../text";
import { MyDogGate } from "./MyDogGate";
import { PhotoSlides } from "./PhotoSlides";
import { cardStyle, mainButton, pageTitle, softButton } from "./styles";

/** 방금 글을 올리고 왔는지. 주소를 옮기면 토스트가 사라져서 도착한 화면이 대신 알린다. */
let hasPosted = false;
export const markPosted = () => {
  hasPosted = true;
};

/** 내가 올린 글을 보고 지우는 화면 */
export function MyPosts() {
  return <MyDogGate next="/community/photos/mine">{() => <PostList />}</MyDogGate>;
}

function PostList() {
  const { items, isFailed, setItems } = useList(fetchMyPosts);
  const onPhotoError = useFreshPhotos(async () => setItems(await fetchMyPosts()));
  const { toast, showToast } = useToast();
  const { remove, dialog } = useDeletePost(showToast);

  useEffect(() => {
    if (!hasPosted) return;
    hasPosted = false;
    showToast("사진을 올렸어요.");
  }, [showToast]);

  return (
    <div className="mx-auto w-full max-w-[772px] pt-4">
      <h1 className={pageTitle}>내 글</h1>
      {isFailed ? <p role="alert" className="py-16 text-center text-[15px]">내 글을 불러오지 못했어요. 새로고침해 주세요.</p>
        : !items ? <p role="status" className="py-16 text-center text-[15px] text-foreground-muted">내 글을 불러오는 중이에요.</p>
        : items.length === 0 ? <p className="py-16 text-center text-[15px] text-foreground-muted">아직 올린 글이 없어요.</p>
        : (
          <ul onErrorCapture={onPhotoError} className="mt-3 grid items-start gap-4 sm:grid-cols-2">
            {items.map((post) => (
              <li key={post.postId} className={`min-w-0 ${cardStyle}`}>
                <div className="flex items-center gap-2.5">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[15px] font-bold">{post.petName}</h2>
                    {petFacts(post) && <p className="text-[13px] text-foreground-muted">올릴 때 {petFacts(post)}</p>}
                  </div>
                  <button type="button" className={softButton}
                    onClick={() => void remove(post.postId, () => setItems((posts) => posts && posts.filter(({ postId }) => postId !== post.postId)))}>
                    삭제
                  </button>
                </div>
                {post.isHidden && <p className="mt-2 rounded-xl bg-warn-soft px-3 py-2 text-[13px] break-keep text-warn">신고가 여러 번 들어와서 다른 보호자에게 보이지 않아요.</p>}
                <div className="mt-2.5"><PhotoSlides imageUrls={post.imageUrls} petName={post.petName} /></div>
                {post.content && <p className="mt-2.5 text-[15px] leading-[1.6] break-words whitespace-pre-line">{post.content}</p>}
                {post.hashtags.length > 0 && <p className="mt-1 text-[14px] font-bold break-words text-brand">{post.hashtags.map((tag) => `#${tag}`).join(" ")}</p>}
                {post.products.map(({ productId, name }) => <p key={productId} className="mt-1 text-[13px] text-foreground-muted">태그: {name}</p>)}
              </li>
            ))}
          </ul>
        )}
      <div className="mt-6 flex flex-wrap justify-center gap-2.5">
        <Link href="/community" className={softButton}>친구들 소식 보기</Link>
        <Link href={WRITE_PATH} className={mainButton}>사진 올리기</Link>
      </div>
      {dialog}
      {toast}
    </div>
  );
}
