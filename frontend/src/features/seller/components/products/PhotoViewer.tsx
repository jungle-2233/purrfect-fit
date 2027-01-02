"use client";

import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Card } from "@/components/Card";
import { resolveAssetUrl } from "@/lib/assetUrl";
import { plainButton } from "../place/fields";

/** 상품 사진을 한 장씩 넘겨 본다. 긴 상세 사진은 안에서 내려 본다. */
export function PhotoViewer({ photos }: { photos: string[] }) {
  // 사이즈표는 대표 사진보다 상세 사진에 있다
  const [index, setIndex] = useState(photos.length > 1 ? 1 : 0);
  const name = index === 0 ? "대표 사진" : `상세 사진 ${index} / ${photos.length - 1}`;
  return (
    <Card title={name}>
      <div tabIndex={0} role="region" aria-label={`${name} 보기`} className="max-h-[65vh] overflow-y-auto rounded-xl border border-(--line) bg-(--field) focus-visible:outline-2 focus-visible:outline-(--brand)">
        <AssetImage key={photos[index]} src={photos[index]} alt={name} className="w-full" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {photos.length > 1 && (
          <>
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)} className={plainButton}>이전 사진</button>
            <button type="button" disabled={index === photos.length - 1} onClick={() => setIndex(index + 1)} className={plainButton}>다음 사진</button>
          </>
        )}
        <a href={resolveAssetUrl(photos[index])} target="_blank" rel="noreferrer" className={plainButton}>크게 보기</a>
      </div>
    </Card>
  );
}
