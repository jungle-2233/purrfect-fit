"use client";

import Link from "next/link";
import { useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { petFacts, similarReason } from "../text";
import type { PhotoPost, Reaction } from "../types";
import { PhotoSlides } from "./PhotoSlides";
import { PostMenu } from "./PostMenu";
import { ReportForm } from "./ReportForm";
import { cardStyle, mainButton, softButton } from "./styles";

type Props = {
  post: PhotoPost;
  dog: DogProfile | null;
  /** 로그인하지 않았으면 안내를 띄우고 false를 돌려준다. */
  canAct: () => boolean;
  onReact: (kind: Reaction, isOn: boolean) => void;
  onReport: (reason: string) => Promise<void>;
  onDelete: () => void;
  onLeave: () => void;
};

/** 글 하나. 넓은 화면은 왼쪽에 사진, 오른쪽에 글과 상품을 두고 휴대폰은 아래로 잇는다. */
export function FeedPost({ post, dog, canAct, onReact, onReport, onDelete, onLeave }: Props) {
  const { postId, petName, content, imageUrls, hashtags, products, likeCount, isLiked, isSaved } = post;
  const [isReporting, setIsReporting] = useState(false);
  const facts = petFacts(post);
  const reason = similarReason(dog, post);
  return (
    <article id={postId} aria-label={`${petName} 보호자의 글`} className="grid scroll-mt-4 gap-3 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="rounded-[22px] bg-white p-4"><PhotoSlides imageUrls={imageUrls} petName={petName} /></div>
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className={cardStyle}>
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <h3 className="truncate text-[24px] font-bold tracking-[-0.02em]">{petName}</h3>
              {facts && <p className="mt-1 text-[14px] text-foreground-muted">올릴 때 {facts}</p>}
            </div>
            {post.isMine
              ? <PostMenu petName={petName} label="삭제하기" onPick={onDelete} />
              : <PostMenu petName={petName} label="신고하기" onPick={() => canAct() && setIsReporting(true)} />}
          </div>
          {reason && <p className="mt-2.5 w-fit rounded-full bg-surface-muted px-3 py-1 text-[13px] font-bold break-keep text-brand">{reason}</p>}
          {isReporting && <ReportForm onSave={onReport} onClose={() => setIsReporting(false)} />}
          {content && <p className="mt-3 text-[16px] leading-[1.6] break-words whitespace-pre-line">{content}</p>}
          {hashtags.length > 0 && <p className="mt-2 text-[15px] font-bold break-words text-brand">{hashtags.map((tag) => `#${tag}`).join(" ")}</p>}
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button type="button" aria-pressed={isLiked} onClick={() => onReact("like", !isLiked)} className={softButton}><span aria-hidden className="mr-1.5">♥</span>좋아요 {likeCount}</button>
            <button type="button" aria-pressed={isSaved} onClick={() => onReact("save", !isSaved)} className={softButton}>{isSaved ? "저장됨" : "저장"}</button>
          </div>
        </div>
        {products.map(({ productId, name, isActive }) => (
          <div key={productId} className={cardStyle}>
            <p className="text-[13px] text-foreground-muted">이 사진 속 상품 · 구매 확인</p>
            <p className="mt-1 text-[18px] font-bold break-keep">{name}</p>
            {isActive
              ? <Link href={`/products/${productId}`} onClick={onLeave} className={`mt-3 w-full ${mainButton}`}>상품 보기</Link>
              : <p className="mt-2 text-[14px] text-foreground-muted">판매가 끝났어요.</p>}
          </div>
        ))}
      </div>
    </article>
  );
}
