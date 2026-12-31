import { useState, type ChangeEvent } from "react";
import { checkPhoto, shrinkPhoto } from "@/lib/photo";

/** 고른 사진을 limit장까지 줄여 data URL로 돌려준다. 쓸 수 있는 사진이 없으면 빈 목록이다. */
export function usePickPhotos() {
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState("");

  async function read(event: ChangeEvent<HTMLInputElement>, limit: number): Promise<string[]> {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
    if (files.length === 0) return [];
    setIsReading(true);
    let problem = files.length > limit ? `지금은 ${limit}장까지 넣을 수 있어서 앞의 ${limit}장만 골랐어요.` : "";
    const photos: string[] = [];
    for (const file of files.slice(0, limit)) {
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
    return photos;
  }

  return { isReading, error, read };
}
