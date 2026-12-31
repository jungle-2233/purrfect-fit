"use client";

import Link from "next/link";
import { useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { petFacts, similarReasons } from "../text";
import type { PhotoPost, Reaction } from "../types";
import { PhotoSlides } from "./PhotoSlides";
import { PostMenu } from "./PostMenu";
import { ReportForm } from "./ReportForm";
import { onPhoto } from "./styles";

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

/** 사진 위에 두 줄까지 보이는 글 길이. 이보다 길면 접어 둔다. */
const SHORT = 40;
const panelStyle = `pointer-events-auto min-h-0 overflow-y-auto rounded-[20px] px-4 py-3.5 [scrollbar-width:thin] ${onPhoto}`;

/** 글 하나. 사진 위에 고른 이유, 버튼, 글과 상품을 얹는다. */
export function FeedPost({ post, dog, canAct, onReact, onReport, onDelete, onLeave }: Props) {
  const { postId, petName, content, imageUrls, hashtags, products, likeCount, isLiked, isSaved } = post;
  const [isReporting, setIsReporting] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const facts = petFacts(post);
  const reasons = similarReasons(dog, post);
  const isLong = (content?.length ?? 0) > SHORT || !!content?.includes("\n") || hashtags.length > 0 || products.length > 1;
  return (
    <article id={postId} aria-label={`${petName} 보호자의 글`}
      className="relative aspect-[3/4.3] w-full max-w-[410px] scroll-mt-4 overflow-hidden rounded-[28px] sm:aspect-[410/540] sm:w-[calc(50%-10px)] lg:w-[calc((100%-40px)/3)]">
      <PhotoSlides imageUrls={imageUrls} petName={petName} isCover />
      {reasons.length > 0 && <p className={`absolute top-3.5 left-3.5 rounded-[14px] px-3.5 py-[7px] text-[13px] font-bold ${onPhoto}`}>{reasons.join(" · ")}</p>}
      <div className={`absolute top-2.5 right-3.5 z-10 rounded-full ${onPhoto}`}>
        {post.isMine
          ? <PostMenu petName={petName} label="삭제하기" onPick={onDelete} />
          : <PostMenu petName={petName} label="신고하기" onPick={() => canAct() && setIsReporting(true)} />}
      </div>
      {/* 글이 길어도 이 칸 안에서 내려 보고, 사진 위쪽은 가리지 않는다 */}
      <div className="pointer-events-none absolute inset-x-3.5 top-[42%] bottom-3.5 flex flex-col justify-end gap-2">
        {isReporting ? (
          <div className={panelStyle}><ReportForm onSave={onReport} onClose={() => setIsReporting(false)} /></div>
        ) : (
          <>
            <div className={`pointer-events-auto flex shrink-0 gap-2 self-end ${isOpen ? "" : "flex-col"}`}>
              <ReactButton label={`좋아요 ${likeCount}`} isOn={isLiked} count={likeCount} onClick={() => onReact("like", !isLiked)} d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z" />
              <ReactButton label="저장" isOn={isSaved} onClick={() => onReact("save", !isSaved)} d="M6 4h12v17l-6-4-6 4z" />
            </div>
            <div className={panelStyle}>
              <div className="flex items-baseline gap-1.5">
                <h3 className="truncate text-[15px] font-bold">{petName}</h3>
                {facts && <p className="min-w-0 flex-1 truncate text-[13px] text-foreground-muted">올릴 때 {facts}</p>}
                {isLong && <button type="button" aria-expanded={isOpen} aria-label={`${petName}의 글 ${isOpen ? "접기" : "더 보기"}`} onClick={() => setIsOpen(!isOpen)} className="-my-2.5 ml-auto min-h-11 shrink-0 cursor-pointer pl-2 text-[13px] font-bold text-brand hover:underline">{isOpen ? "접기" : "더 보기"}</button>}
              </div>
              {content && <p className={`mt-1 text-[14px] leading-[1.55] break-words ${isOpen ? "whitespace-pre-line" : "line-clamp-2"}`}>{content}</p>}
              {hashtags.length > 0 && (isOpen || !content) && <p className={`mt-1 text-[14px] font-bold text-brand ${isOpen ? "break-words" : "truncate"}`}>{hashtags.map((tag) => `#${tag}`).join(" ")}</p>}
              {products.slice(0, isOpen ? undefined : 1).map(({ productId, name, isActive }) => {
                const row = "mt-2.5 flex min-h-11 items-center justify-between gap-2 rounded-[14px] bg-personalized px-3.5 text-[14px] font-bold";
                return isActive
                  ? <Link key={productId} href={`/products/${productId}`} onClick={onLeave} className={`${row} text-brand hover:bg-surface-muted`}><span className="truncate">{name}</span><span className="shrink-0">상품 보기 ›</span></Link>
                  : <p key={productId} className={row}><span className="truncate">{name}</span><span className="shrink-0 font-normal text-foreground-muted">판매 끝</span></p>;
              })}
            </div>
          </>
        )}
      </div>
    </article>
  );
}

function ReactButton({ label, isOn, count = 0, d, onClick }: { label: string; isOn: boolean; count?: number; d: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-pressed={isOn} onClick={onClick} className={`grid size-[46px] cursor-pointer place-content-center justify-items-center rounded-full ${onPhoto}`}>
      <svg viewBox="0 0 24 24" className={count > 0 ? "size-[18px] text-brand" : "size-[22px] text-brand"} fill={isOn ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
      {count > 0 && <span aria-hidden className="text-[11px] leading-none font-bold text-brand">{count}</span>}
    </button>
  );
}
