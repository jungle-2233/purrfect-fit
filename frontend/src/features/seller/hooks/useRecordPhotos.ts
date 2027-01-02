import { useState } from "react";
import { checkPhoto, shrinkPhoto } from "@/lib/photo";

export const PHOTO_MAX = 5;

/** 기록에 넣을 사진을 줄여서 들고 있는다. */
export function useRecordPhotos() {
  const [photos, setPhotos] = useState<string[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string>();

  async function add(files: File[]) {
    const room = PHOTO_MAX - photos.length;
    let problem = files.length > room ? `사진은 ${PHOTO_MAX}장까지 넣을 수 있어요.` : undefined;
    const added: string[] = [];
    setIsReading(true);
    for (const file of files.slice(0, room)) {
      const reason = checkPhoto(file);
      try {
        if (!reason) added.push(await shrinkPhoto(file));
      } catch {
        problem = "열 수 없는 사진이 있어요. 다른 사진을 골라 주세요.";
      }
      problem = reason ?? problem;
    }
    setPhotos([...new Set([...photos, ...added])]);
    setError(problem);
    setIsReading(false);
  }

  function remove(photo: string) {
    setPhotos(photos.filter((one) => one !== photo));
    setError(undefined);
  }

  return { photos, isReading, error, add, remove };
}
