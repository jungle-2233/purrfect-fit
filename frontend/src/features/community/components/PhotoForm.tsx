"use client";

import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { checkPhoto, PHOTO_GUIDE, PHOTO_TYPES, shrinkPhoto } from "@/lib/photo";
import { useSubmit } from "../hooks/useSubmit";
import { BODY_MAX, PHOTO_MAX } from "../text";
import { fieldStyle, mainButton, softButton } from "./styles";

type Props = { onSave: (imageUrls: string[], content: string) => Promise<void>; onClose: () => void };

/** 사진 글을 쓰는 칸. 사진은 줄이면서 다시 그려 위치 정보가 남지 않는다. */
export function PhotoForm({ onSave, onClose }: Props) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [content, setContent] = useState("");
  const [isReading, setIsReading] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  const { isSaving, error, submit } = useSubmit();
  const left = PHOTO_MAX - photos.length;

  async function pick(files: File[]) {
    const wrong = files.length > left ? `사진은 ${PHOTO_MAX}장까지 올릴 수 있어요.` : files.map(checkPhoto).find(Boolean);
    setPhotoError(wrong ?? undefined);
    if (wrong) return;
    setIsReading(true);
    try {
      const added: string[] = [];
      for (const file of files) added.push(await shrinkPhoto(file)); // 큰 사진을 한꺼번에 열면 휴대폰이 느려진다
      setPhotos((before) => [...new Set([...before, ...added])]);
    } catch (cause) {
      console.error("사진을 읽지 못했어요.", cause);
      setPhotoError("사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
    } finally {
      setIsReading(false);
    }
  }

  return (
    <form aria-label="사진 올리기" className="flex flex-col gap-4 rounded-2xl border border-surface-border p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await submit(() => onSave(photos, content))) onClose();
      }}>
      <div>
        <p className="text-[14px] font-bold">사진 <span className="font-normal text-foreground-muted">{photos.length}/{PHOTO_MAX}</span></p>
        <div className="mt-2 flex flex-wrap gap-2.5">
          {photos.map((photo, index) => (
            <div key={photo} className="relative">
              {/* 방금 고른 사진이라 최적화할 주소가 없다 */}
              <span role="img" aria-label={`고른 사진 ${index + 1}`} style={{ backgroundImage: `url(${photo})` }} className="block size-24 rounded-xl bg-cover bg-center" />
              <button type="button" aria-label={`사진 ${index + 1} 빼기`} onClick={() => setPhotos(photos.filter((other) => other !== photo))}
                className="absolute -top-2 -right-2 grid size-8 cursor-pointer place-items-center rounded-full bg-brand text-[18px] text-white">
                <span aria-hidden>×</span>
              </button>
            </div>
          ))}
          {left > 0 && (
            <label className="grid size-24 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-brand-soft text-center text-[14px] font-bold text-brand focus-within:outline-2 focus-within:outline-brand hover:bg-surface">
              {isReading ? "읽는 중" : "사진 고르기"}
              <input type="file" multiple disabled={isReading} accept={PHOTO_TYPES.join(",")} className="sr-only"
                onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void pick(files); }} />
            </label>
          )}
        </div>
        <p className="mt-2 text-[13px] text-foreground-muted">{PHOTO_GUIDE}</p>
        <ErrorText id="photo-error">{photoError}</ErrorText>
      </div>
      <label className="text-[14px] font-bold">
        글 <span className="font-normal text-foreground-muted">(안 써도 돼요)</span>
        <textarea rows={3} maxLength={BODY_MAX} value={content} onChange={(event) => setContent(event.target.value)} className={`mt-2 resize-y font-normal ${fieldStyle}`} />
      </label>
      <ErrorText id="photo-save-error">{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={softButton}>취소</button>
        <button type="submit" disabled={isSaving || isReading || photos.length === 0} className={mainButton}>{isSaving ? "올리는 중" : "올리기"}</button>
      </div>
    </form>
  );
}
