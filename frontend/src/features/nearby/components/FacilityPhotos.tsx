"use client";

import { useRef, useState } from "react";
import { AssetImage } from "@/components/AssetImage";

export function FacilityPhotos({ name, images }: { name: string; images: string[] }) {
  const [selected, setSelected] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!images.length) return null;
  const index = Math.min(selected, images.length - 1);
  const alt = (position: number) => `${name} 사진 ${position + 1}`;

  return (
    <div className="mb-5">
      <div className="relative">
        <AssetImage src={images[index]} alt={alt(index)} loading="eager"
          className="aspect-[2/1] w-full rounded-2xl object-cover" />
        {images.length > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-black/70 px-3 py-1 text-xs text-white">
          {index + 1} / {images.length}
        </span>}
      </div>
      {images.length > 1 && <>
        <div className="mt-3 flex gap-2 overflow-x-auto p-1" aria-label="사진 미리보기">
          {images.map((url, position) => (
            <button key={url} type="button" onClick={() => setSelected(position)}
              aria-label={alt(position)} aria-pressed={index === position}
              className="w-20 shrink-0 rounded-lg aria-pressed:ring-2 aria-pressed:ring-brand">
              <AssetImage src={url} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
            </button>
          ))}
        </div>
        <button type="button" onClick={() => dialog.current?.showModal()}
          className="mt-3 min-h-11 w-full rounded-xl border border-surface-border font-bold">
          사진 전체 보기
        </button>
        <dialog ref={dialog} aria-label={name + " 사진 갤러리"}
          className="m-auto max-h-[90dvh] w-[min(92vw,42rem)] overflow-y-auto rounded-2xl bg-surface p-4 text-foreground backdrop:bg-black/60">
          <header className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-bold">{name} 사진</h2>
            <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 px-3">닫기</button>
          </header>
          <AssetImage src={images[index]} alt={alt(index)} className="max-h-[50dvh] w-full object-contain" />
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {images.map((url, position) => (
              <button key={url} type="button" onClick={() => setSelected(position)}
                aria-label={alt(position)} aria-pressed={index === position}
                className="rounded-lg aria-pressed:ring-2 aria-pressed:ring-brand">
                <AssetImage src={url} alt="" className="aspect-square w-full rounded-lg object-cover" />
              </button>
            ))}
          </div>
        </dialog>
      </>}
    </div>
  );
}
