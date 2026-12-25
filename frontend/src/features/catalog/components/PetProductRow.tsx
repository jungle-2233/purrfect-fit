"use client";

import Image from "next/image";
import Link from "next/link";
import { useWishlist } from "@/entities/product/useWishlist";
import { withParticle } from "../particle";
import { type PetFit, resultLabels } from "../petFit";
import type { Product } from "../types";
import { HeartIcon } from "@/components/HeartIcon";

const tones = {
  good: { badge: "bg-safe-soft text-safe", border: "border-surface-border" },
  check: { badge: "bg-warn-soft text-warn", border: "border-[#ecd9b4]" },
  bad: { badge: "bg-danger-soft text-danger", border: "border-surface-border" },
};

export function PetProductRow({ item, fit, rank, dogName }: { item: Product; fit: PetFit; rank: number; dogName: string }) {
  const { liked, toggle } = useWishlist(item.productId);
  const tone = tones[fit.tone];
  // 좋은 후기만 고르지 않도록 목록의 첫 후기를 그대로 보여 준다.
  const quote = fit.similar[0];

  return (
    <li className={`relative flex flex-wrap gap-x-5 gap-y-3 rounded-2xl border bg-white p-3 sm:flex-nowrap ${fit.recommended ? "border-2 border-safe" : tone.border}`}>
      <div className="relative size-[104px] shrink-0 overflow-hidden rounded-xl bg-[#f7f6f5] sm:size-[128px]">
        <Image src={item.imageUrl} alt="" fill sizes="128px" className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
        <span className={`absolute top-0 left-0 rounded-br-lg px-2 py-1 text-xs font-black ${fit.recommended ? "bg-safe text-white" : tone.badge}`}>
          {String(rank).padStart(2, "0")}
        </span>
      </div>
      <div className="min-w-0 flex-1 py-1">
        <p className="flex flex-wrap gap-1.5 text-xs font-bold">
          {fit.recommended && <span className="rounded bg-safe px-2 py-1 text-white">{dogName} 추천</span>}
          <span className={`rounded px-2 py-1 ${tone.badge}`}>{fit.badge}</span>
        </p>
        <h3 className="mt-1.5 text-[17px] leading-snug font-black">{item.name}</h3>
        <p className="mt-0.5 text-[13px] text-foreground-muted">{item.brand} · {item.choices.join(" · ")}</p>
        {quote ? (
          <p className="mt-1.5 text-[13px]">
            <b className="text-safe">{withParticle(dogName, "과", "와")} 비슷한 {fit.similar.length}마리 중 {fit.goodCount}마리 {resultLabels(item).good}</b>
            <span className="block text-foreground-muted">{quote.breed} {quote.weightKg}kg · “{quote.text}”</span>
          </p>
        ) : (
          <p className="mt-1.5 text-[13px] text-foreground-muted">비슷한 아이의 후기가 아직 없어요.</p>
        )}
      </div>
      <div className="flex w-full items-center justify-between gap-3 sm:w-[156px] sm:flex-col sm:items-end sm:py-1">
        <strong className="text-lg font-black">{item.price}</strong>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={liked ? "관심 상품 해제" : "관심 상품 담기"} aria-pressed={liked} onClick={toggle}
            className="grid size-9 place-items-center rounded-lg border border-surface-border">
            <HeartIcon filled={liked} />
          </button>
          <Link href={`/products/${item.productId}`} aria-label={`${item.name} 상세 보기`}
            className={`rounded-lg border px-4 py-2 text-[13px] font-bold whitespace-nowrap ${fit.recommended ? "border-safe text-safe" : "border-surface-border"}`}>
            상세 보기 ›
          </Link>
        </div>
      </div>
    </li>
  );
}
