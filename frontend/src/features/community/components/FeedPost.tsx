"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PawIcon } from "@/components/icons";
import { elapsed } from "@/components/notifications/inbox";
import type { DogProfile } from "@/entities/pet/types";
import { petFacts, similarReasons } from "../text";
import type { PhotoPost, Reaction } from "../types";
import { PhotoSlides } from "./PhotoSlides";
import { PostMenu } from "./PostMenu";
import { ReportForm } from "./ReportForm";
import { TryOnLink } from "./TryOnLink";
import { cardStyle, tagStyle } from "./styles";

type Props = {
  post: PhotoPost;
  dog: DogProfile | null;
  /** 올린 지 얼마나 됐는지 재는 기준 시각 */
  now: number;
  /** 로그인하지 않았으면 안내를 띄우고 false를 돌려준다. */
  canAct: () => boolean;
  onReact: (kind: Reaction, isOn: boolean) => void;
  onReport: (reason: string) => Promise<void>;
  onDelete: () => void;
  onLeave: () => void;
};

/** 글 하나. 위에서부터 누구인지, 사진, 좋아요와 저장, 글과 상품이 이어진다. */
export function FeedPost({ post, dog, now, canAct, onReact, onReport, onDelete, onLeave }: Props) {
  const { postId, petName, content, imageUrls, hashtags, products, likeCount, isLiked, isSaved } = post;
  const [isReporting, setIsReporting] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const reasons = similarReasons(dog, post);
  const text = useRef<HTMLParagraphElement>(null);
  const [isCut, setIsCut] = useState(false);
  const isLong = isCut || !!content?.includes("\n");

  // 두 줄에서 잘리는지는 이름 길이와 화면 폭에 따라 달라 직접 잰다
  useEffect(() => {
    if (isOpen || !text.current) return;
    const observer = new ResizeObserver(([{ target }]) => setIsCut(target.scrollHeight > target.clientHeight));
    observer.observe(text.current);
    return () => observer.disconnect();
  }, [isOpen]);

  return (
    <article id={postId} aria-label={`${petName} 보호자의 글`} className="scroll-mt-4 border-b border-surface-border pb-6">
      <div className="flex items-center gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft"><PawIcon className="w-5 text-brand" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-bold">{petName}</h3>
            {reasons.length > 0 && <p className={`shrink-0 ${tagStyle}`}>{reasons.join(" · ")}</p>}
          </div>
          <p className="truncate text-[13px] text-foreground-muted">{[petFacts(post), elapsed(post.createdAt, now)].filter(Boolean).join(" · ")}</p>
        </div>
        {post.isMine
          ? <PostMenu petName={petName} label="삭제하기" onPick={onDelete} />
          : <PostMenu petName={petName} label="신고하기" onPick={() => canAct() && setIsReporting(true)} />}
      </div>
      {isReporting && <div className={`mt-2.5 ${cardStyle}`}><ReportForm onSave={onReport} onClose={() => setIsReporting(false)} /></div>}
      <div className="mt-2.5"><PhotoSlides imageUrls={imageUrls} petName={petName} /></div>
      {/* 아이콘의 왼쪽과 오른쪽 끝을 사진에 맞춘다 */}
      <div className="-mx-2 mt-1 flex justify-between">
        <ReactButton label="좋아요" isOn={isLiked} onClick={() => onReact("like", !isLiked)} d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z" />
        <ReactButton label="저장" isOn={isSaved} onClick={() => onReact("save", !isSaved)} d={BOOKMARK} />
      </div>
      {likeCount > 0 && <p className="text-[14px] font-bold">좋아요 {likeCount.toLocaleString()}개</p>}
      {content && (
        <p ref={text} className={`mt-1 text-[15px] leading-[1.55] break-words ${isOpen ? "whitespace-pre-line" : "line-clamp-2"}`}><b className="mr-1.5">{petName}</b>{content}</p>
      )}
      {isLong && <button type="button" aria-expanded={isOpen} aria-label={`${petName}의 글 ${isOpen ? "접기" : "더 보기"}`} onClick={() => setIsOpen(!isOpen)} className="min-h-11 cursor-pointer text-[14px] text-foreground-muted hover:underline">{isOpen ? "접기" : "더 보기"}</button>}
      {hashtags.length > 0 && <p className="mt-1 text-[14px] font-bold break-words text-brand">{hashtags.map((tag) => `#${tag}`).join(" ")}</p>}
      {products.map(({ productId, name, isActive }) => {
        const row = "flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-[14px] bg-white px-3.5 text-[14px] font-bold";
        return isActive
          ? <div key={productId} className="mt-2.5 flex gap-2">
              <Link href={`/products/${productId}`} onClick={onLeave} className={`${row} text-brand hover:bg-surface-muted`}><span className="truncate">{name}</span><span className="shrink-0">상품 보기 ›</span></Link>
              <TryOnLink productId={productId} name={name} onLeave={onLeave} />
            </div>
          : <p key={productId} className={`mt-2.5 ${row}`}><span className="truncate">{name}</span><span className="shrink-0 font-normal text-foreground-muted">판매 끝</span></p>;
      })}
    </article>
  );
}

const BOOKMARK = "M6 4h12v17l-6-4-6 4z";

function ReactButton({ label, isOn, d, onClick }: { label: string; isOn: boolean; d: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-pressed={isOn} onClick={onClick} className="grid size-11 cursor-pointer place-items-center rounded-full text-brand hover:bg-surface">
      <svg viewBox="0 0 24 24" className="size-7" fill={isOn ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
    </button>
  );
}
