"use client";

import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { onPhoto } from "./styles";

const arrowStyle = "absolute grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white text-brand shadow-pawfit-sm";

const Arrow = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** 글의 사진을 한 장씩 넘겨 본다. isCover면 부모를 꽉 채우고, 몇 번째 사진인지 숫자로 적는다. */
export function PhotoSlides({ imageUrls, petName, isCover }: { imageUrls: string[]; petName: string; isCover?: boolean }) {
  const [index, setIndex] = useState(0);
  const count = imageUrls.length;
  // 아래쪽에 글이 얹히므로 넘기는 버튼을 위로 올린다
  const arrow = `${arrowStyle} ${isCover ? "top-[34%]" : "top-1/2"}`;
  return (
    <div className={isCover ? "absolute inset-0" : ""}>
      <div className={`relative overflow-hidden bg-surface ${isCover ? "size-full" : "aspect-square rounded-2xl"}`}>
        <AssetImage src={imageUrls[index]} alt={count > 1 ? `${petName} 사진 ${count}장 중 ${index + 1}번째` : `${petName} 사진`} className="size-full object-cover" />
        {index > 0 && <button type="button" aria-label="이전 사진" onClick={() => setIndex(index - 1)} className={`left-2.5 ${arrow}`}><Arrow d="m15 5-7 7 7 7" /></button>}
        {index < count - 1 && <button type="button" aria-label="다음 사진" onClick={() => setIndex(index + 1)} className={`right-2.5 ${arrow}`}><Arrow d="m9 5 7 7-7 7" /></button>}
        {isCover && count > 1 && <span aria-hidden className={`absolute top-[58px] left-3.5 rounded-[14px] px-3 py-1 text-[12px] font-bold ${onPhoto}`}>{index + 1}/{count}</span>}
      </div>
      {!isCover && count > 1 && (
        <div aria-hidden className="flex justify-center gap-1.5 pt-3">
          {imageUrls.map((_, at) => <span key={at} className={`size-2 rounded-full ${at === index ? "bg-brand" : "bg-brand-soft"}`} />)}
        </div>
      )}
    </div>
  );
}
