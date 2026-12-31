import type { PenpalDog } from "./types";

/** 서버가 준 사진 주소는 15분 동안 열린다. 그 전에 새 주소로 바꾼다. */
const KEEP_MS = 10 * 60_000;
const used = new Map<string, { url: string; since: number }>();

const pathOf = (url: string) => url.split("?")[0];

/** 5초마다 사진을 새로 받지 않도록, 같은 사진이면 쓰던 주소를 이어 쓴다. */
export function keepPhotoUrl(dog: PenpalDog, now = Date.now()): PenpalDog {
  if (!dog.imageUrl) return dog;
  const before = used.get(dog.petId);
  if (before && pathOf(before.url) === pathOf(dog.imageUrl) && now - before.since < KEEP_MS) return { ...dog, imageUrl: before.url };
  used.set(dog.petId, { url: dog.imageUrl, since: now });
  return dog;
}
