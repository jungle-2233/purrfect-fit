"use client";

import { useEffect, useRef, type ChangeEvent } from "react";
import { ErrorText } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { checkPhoto, PHOTO_TYPES } from "@/lib/photo";
import { readPricePhoto } from "../../placeApi";
import type { PricePhotoRead } from "../../placeTypes";
import { plainButton } from "./fields";
import { useSave } from "./useSave";

type Props = { placeId: string; hasDrafts: boolean; onRead: (read: PricePhotoRead) => void };

export function PricePhotoButton({ placeId, hasDrafts, onRead }: Props) {
  const { isSaving: isReading, error, setError, save } = useSave();
  const { confirm, dialog } = useConfirm();
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const photo = event.target.files?.[0];
    event.target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
    if (!photo) return;
    const problem = checkPhoto(photo);
    if (problem) return setError(problem);
    if (hasDrafts && !(await confirm("새 사진을 읽을까요?", "새로 읽기", { detail: "아직 저장하지 않은 초안은 사라져요." }))) return;
    const controller = new AbortController();
    request.current = controller;
    await save(async () => {
      const read = await readPricePhoto(placeId, photo, controller.signal); // 작은 글자가 뭉개지지 않게 줄이지 않는다
      if (!controller.signal.aborted) onRead(read);
    });
  }

  return (
    <>
      {dialog}
      <label className={`${plainButton} has-focus-visible:outline-2 has-focus-visible:outline-(--brand) ${isReading ? "pointer-events-none opacity-50" : ""}`}>
        <span role="status">{isReading ? "사진을 읽는 중이에요" : "요금표 사진으로 채우기"}</span>
        <input type="file" accept={PHOTO_TYPES.join(",")} disabled={isReading} onChange={pick} className="sr-only" />
      </label>
      <div className="w-full"><ErrorText id="price-photo-error">{error}</ErrorText></div>
    </>
  );
}
