"use client";

import Link from "next/link";
import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { HeartIcon } from "@/components/HeartIcon";
import type { DogProfile } from "@/entities/pet/types";
import { agoText, petFacts, weightGapText } from "../text";
import type { PhotoPost, Reaction } from "../types";
import { Icon } from "./icons";
import { PhotoSlides } from "./PhotoSlides";
import { ReportForm } from "./ReportForm";
import { cardStyle } from "./styles";

type Props = {
  post: PhotoPost;
  dog: DogProfile | null;
  /** 로그인하지 않았으면 안내를 띄우고 false를 돌려준다. */
  canAct: () => boolean;
  onReact: (kind: Reaction, isOn: boolean) => void;
  onReport: (reason: string) => Promise<void>;
  onDelete: () => void;
};

const iconButton = "flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-[15px] font-bold hover:bg-surface";

/** 사진 글 하나 */
export function PhotoCard({ post, dog, canAct, onReact, onReport, onDelete }: Props) {
  const { petName, weightKg, content, imageUrls, products, likeCount, isLiked, isSaved, isMine, isSimilar, createdAt } = post;
  const [isReporting, setIsReporting] = useState(false);
  const badge = isSimilar && dog && dog.weightKg !== null && weightKg !== null ? weightGapText(dog.name, dog.weightKg, weightKg) : undefined;
  return (
    <article aria-label={`${petName} 보호자의 글`} className={`md:px-6 ${cardStyle}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[16px] font-bold">{petName} 보호자</p>
          <p className="text-[13px] text-foreground-muted">{[petFacts(post), agoText(createdAt, new Date())].filter(Boolean).join(" · ")}</p>
        </div>
        <button type="button" onClick={() => (isMine ? onDelete() : canAct() && setIsReporting(true))}
          className="min-h-11 shrink-0 cursor-pointer rounded-xl px-3 text-[14px] text-foreground-muted hover:bg-surface">
          {isMine ? "지우기" : "신고"}
        </button>
      </div>
      {isReporting && <ReportForm onSave={onReport} onClose={() => setIsReporting(false)} />}
      <PhotoSlides imageUrls={imageUrls} petName={petName} badge={badge} />
      <div className="-mx-2 mt-1 flex justify-between">
        <button type="button" aria-pressed={isLiked} aria-label={`좋아요 ${likeCount}개`} onClick={() => onReact("like", !isLiked)} className={iconButton}>
          <HeartIcon filled={isLiked} />{likeCount}
        </button>
        <button type="button" aria-pressed={isSaved} aria-label="저장" onClick={() => onReact("save", !isSaved)} className={iconButton}>
          <Icon name="save" className={`size-6 ${isSaved ? "fill-brand text-brand" : ""}`} />
        </button>
      </div>
      {content && <p className="text-[15px] leading-[1.6] break-words whitespace-pre-line">{content}</p>}
      {products.map(({ productId, name, imageUrl, isActive }) => {
        const inside = (
          <>
            <AssetImage src={imageUrl} alt="" className="size-10 shrink-0 rounded-lg bg-white object-cover" />
            <span className="min-w-0 text-[15px]"><span className="font-bold">{name}</span><span className="text-foreground-muted"> · {isActive ? `${petName} 보호자가 산 상품` : "판매가 끝났어요"}</span></span>
          </>
        );
        const box = "mt-3 flex min-h-14 items-center gap-3 rounded-xl bg-surface-muted px-3 py-2";
        return isActive
          ? <Link key={productId} href={`/products/${productId}`} className={`${box} transition hover:bg-brand-soft`}>{inside}</Link>
          : <div key={productId} className={box}>{inside}</div>;
      })}
    </article>
  );
}
