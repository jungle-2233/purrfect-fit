"use client";

import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Icon } from "./icons";

const arrowStyle = "absolute top-1/2 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white text-brand shadow-pawfit-sm";

/** 글의 사진을 한 장씩 넘겨 본다. */
export function PhotoSlides({ imageUrls, petName, badge }: { imageUrls: string[]; petName: string; badge?: string }) {
  const [index, setIndex] = useState(0);
  const count = imageUrls.length;
  return (
    <div>
      <div className="relative aspect-square overflow-hidden rounded-xl bg-surface sm:aspect-[4/3]">
        <AssetImage src={imageUrls[index]} alt={count > 1 ? `${petName} 사진 ${count}장 중 ${index + 1}번째` : `${petName} 사진`} className="size-full object-cover" />
        {badge && <span className="absolute top-3.5 left-3.5 rounded-full bg-brand px-3.5 py-1.5 text-[14px] font-bold text-white">{badge}</span>}
        {index > 0 && <button type="button" aria-label="이전 사진" onClick={() => setIndex(index - 1)} className={`left-2.5 ${arrowStyle}`}><Icon name="back" className="size-5" /></button>}
        {index < count - 1 && <button type="button" aria-label="다음 사진" onClick={() => setIndex(index + 1)} className={`right-2.5 ${arrowStyle}`}><Icon name="next" className="size-5" /></button>}
      </div>
      {count > 1 && (
        <div aria-hidden className="flex justify-center gap-1.5 pt-3">
          {imageUrls.map((url, at) => <span key={url} className={`size-2 rounded-full ${at === index ? "bg-brand" : "bg-brand-soft"}`} />)}
        </div>
      )}
    </div>
  );
}
