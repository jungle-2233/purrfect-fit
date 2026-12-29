import { blobToDataUrl } from "@/lib/photo";
import { MAKER_URL } from "./customDog";
import { toDataUrls } from "./photoData";
import { photoKeyOf } from "./petModel";
import type { PetImage } from "./types";
import { toOriginals } from "./uploadedPhotos";

const TIMEOUT_MS = 60_000;
/** 서버가 쓰는 방향. 뒷모습과 배 사진은 보내지 않는다. */
const ANGLES: PetImage["angle"][] = ["front", "left", "right"];

// 화면을 옮겨 다녀도 다시 받지 않게 마지막 사진의 그림 하나만 기억한다.
let latest: { key: string; picture: Promise<string | null> } | null = null;

async function request(images: PetImage[]): Promise<string | null> {
  try {
    const photos = await toDataUrls(images);
    const response = await fetch(`${MAKER_URL}/sticker`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: photos.map(({ angle, imageUrl }) => ({ angle, imageUrl })) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`사진에서 강아지를 오려 내지 못했어요. (${response.status})`);
    return await blobToDataUrl(await response.blob());
  } catch (error) {
    console.warn("오려 낸 사진 대신 비슷한 강아지를 보여줘요.", error);
    return null;
  }
}

/** 사진에서 강아지만 오려 흰 테두리를 두른 그림(data URL). 3D를 만드는 동안 보여준다. 만들지 못하면 null */
export function fetchDogSticker(images: PetImage[]): Promise<string | null> {
  const photos = toOriginals(images.filter(({ angle }) => ANGLES.includes(angle)));
  if (photos.length === 0) return Promise.resolve(null);
  const key = photoKeyOf(photos);
  if (latest?.key === key) return latest.picture;
  const work = { key, picture: request(photos) };
  latest = work;
  void work.picture.then((picture) => {
    if (picture === null && latest === work) latest = null; // 실패는 기억하지 않고 다음에 다시 해 본다
  });
  return work.picture;
}
