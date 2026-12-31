import { useState, type ChangeEvent } from "react";
import { checkPhoto, shrinkPhoto } from "@/lib/photo";
import { PHOTO_MAX } from "../text";

/** 고른 사진을 줄여 data URL로 넘긴다. 쓸 수 있는 사진이 없으면 전에 고른 사진을 그대로 둔다. */
export function usePickPhotos(onPicked: (photos: string[]) => void) {
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState("");

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
    if (files.length === 0) return;
    setIsReading(true);
    let problem = files.length > PHOTO_MAX ? `사진은 ${PHOTO_MAX}장까지 올릴 수 있어요. 앞의 ${PHOTO_MAX}장만 골랐어요.` : "";
    const photos: string[] = [];
    for (const file of files.slice(0, PHOTO_MAX)) {
      const reason = checkPhoto(file);
      if (reason) {
        problem = reason;
        continue;
      }
      try {
        photos.push(await shrinkPhoto(file));
      } catch (cause) {
        console.error("사진을 열지 못했어요.", cause);
        problem = "열 수 없는 사진이 있어요. 다른 사진을 골라 주세요.";
      }
    }
    setError(problem);
    setIsReading(false);
    if (photos.length > 0) onPicked(photos);
  }

  return { isReading, error, pick };
}
