"use client";

import Image from "next/image";
import { useState, type ChangeEvent } from "react";
import { ErrorText } from "@/components/Card";
import { checkPhoto, PHOTO_GUIDE, PHOTO_TYPES, shrinkPhoto } from "@/lib/photo";

/** 서버도 후기 하나에 5장까지만 받는다. */
const MAX_PHOTOS = 5;

/** 후기에 올릴 사진을 고른다. photos는 줄인 사진의 data URL이고, 고칠 때는 저장된 사진 주소도 들어 있다. */
export function ReviewPhotoPicker({ photos, onChange }: { photos: string[]; onChange: (photos: string[]) => void }) {
  const [error, setError] = useState("");

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
    const room = MAX_PHOTOS - photos.length;
    let problem = files.length > room ? `사진은 ${MAX_PHOTOS}장까지 올릴 수 있어요.` : "";
    const added: string[] = [];
    for (const file of files.slice(0, room)) {
      const reason = checkPhoto(file);
      if (reason) {
        problem = reason;
        continue;
      }
      try {
        added.push(await shrinkPhoto(file));
      } catch {
        problem = "열 수 없는 사진이 있어요. 다른 사진을 골라 주세요.";
      }
    }
    setError(problem);
    onChange([...photos, ...added]);
  }

  return (
    <div className="mb-4">
      <p className="mb-3 text-base font-bold">
        사진 <span className="text-sm font-normal text-(--sub)">(안 올려도 돼요 · {MAX_PHOTOS}장까지 · {PHOTO_GUIDE})</span>
      </p>
      <ul className="flex flex-wrap gap-2">
        {photos.map((photo, index) => (
          <li key={index} className="relative size-20 overflow-hidden rounded-lg border border-(--line)">
            <Image src={photo} alt={`고른 사진 ${index + 1}`} fill unoptimized className="object-cover" />
            <button
              type="button"
              aria-label={`고른 사진 ${index + 1} 빼기`}
              onClick={() => onChange(photos.filter((_, i) => i !== index))}
              className="absolute top-1 right-1 size-6 cursor-pointer rounded-full bg-black/60 text-xs text-white"
            >
              ✕
            </button>
          </li>
        ))}
        {photos.length < MAX_PHOTOS && (
          <li>
            <label className="flex size-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-(--line) text-2xl text-(--sub) hover:border-(--brand) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand)">
              <span aria-hidden="true">+</span>
              <span className="sr-only">사진 고르기</span>
              <input type="file" accept={PHOTO_TYPES.join(",")} multiple onChange={pick} className="sr-only" />
            </label>
          </li>
        )}
      </ul>
      <ErrorText id="review-photo-error">{error}</ErrorText>
    </div>
  );
}
