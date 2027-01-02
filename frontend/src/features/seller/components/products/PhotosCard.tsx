"use client";

import { useEffect, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Card, ErrorText } from "@/components/Card";
import { checkPhoto } from "@/lib/photo";
import { PhotoPicker } from "../place/PhotoPicker";

const MAX_DETAILS = 9; // 아래 세 값은 서버의 product_photos.py와 같다
const MAX_MB = 15;
const MAX_TOTAL_MB = 50;
const MB = 1024 * 1024;
const TILE = "grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl";
const ADD = `${TILE} cursor-pointer border border-dashed border-(--sub) bg-(--field) text-xs font-bold text-(--brand)`;

type Props = {
  note: string;
  cover: File | null;
  details: File[];
  onCover: (photo: File) => void;
  onDetails: (photos: File[]) => void;
};

export function PhotosCard({ note, cover, details, onCover, onDetails }: Props) {
  const [error, setError] = useState<string>();

  function pickCover(photo: File) {
    const problem = checkPhoto(photo);
    setError(problem ?? undefined);
    if (!problem) onCover(photo);
  }

  function addDetail(photo: File) {
    const total = details.reduce((sum, { size }) => sum + size, photo.size);
    // 사이즈표가 흐려지지 않게 줄이지 않고 그대로 보내서, 크기를 더 좁게 본다
    const problem = checkPhoto(photo)
      ?? (photo.size > MAX_MB * MB ? `상세 사진은 한 장에 ${MAX_MB}MB까지 올릴 수 있어요.` : null)
      ?? (total > (MAX_TOTAL_MB - 2) * MB ? `상세 사진은 모두 합쳐 ${MAX_TOTAL_MB - 2}MB까지 올릴 수 있어요.` : null);
    setError(problem ?? undefined);
    if (!problem) onDetails([...details, photo]);
  }

  return (
    <Card title="3. 사진">
      <p className="mb-3 text-xs text-(--sub)">{note}</p>
      <div className="flex flex-wrap gap-3">
        {cover && <div className={`relative ${TILE}`}><Preview photo={cover} alt="대표 사진" /></div>}
        <PhotoPicker label={cover ? "대표 사진 바꾸기" : "대표 사진 고르기"} className={ADD} isDisabled={false} onPick={pickCover}>
          {cover ? "대표 바꾸기" : "+ 대표 사진"}
        </PhotoPicker>
        {details.map((photo, index) => (
          <div key={`${photo.name}-${index}`} className={`relative border border-(--line) ${TILE}`}>
            <Preview photo={photo} alt={`상세 사진 ${index + 1}`} />
            <button type="button" aria-label={`상세 사진 ${index + 1} 빼기`} onClick={() => onDetails(details.filter((_, other) => other !== index))}
              className="absolute inset-x-1.5 bottom-1.5 min-h-8 cursor-pointer rounded-lg bg-white/90 text-xs font-bold text-(--brand)">
              빼기
            </button>
          </div>
        ))}
        {details.length < MAX_DETAILS && (
          <PhotoPicker label="상세 사진 추가" className={ADD} isDisabled={false} onPick={addDetail}>+ 상세 사진</PhotoPicker>
        )}
      </div>
      <div className="mt-3 empty:hidden"><ErrorText id="product-photos-error">{error}</ErrorText></div>
    </Card>
  );
}

function Preview({ photo, alt }: { photo: File; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(photo);
    const timer = setTimeout(() => setUrl(next));
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(next);
    };
  }, [photo]);
  return url ? <AssetImage src={url} alt={alt} className="size-full object-cover" /> : null;
}
