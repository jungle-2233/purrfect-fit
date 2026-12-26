import type { PetImage } from "./types";

const MAX = 5; // 한 번에 올리는 방향의 수
/** 이 화면에서 방금 올린 사진의 원본. 파일 경로 => data URL. 새로고침하면 사라진다. */
const uploaded = new Map<string, string>();

export const isDataUrl = (imageUrl: string) => imageUrl.startsWith("data:");

/** 사진 파일을 알아보는 값. 서버가 준 주소는 열 때마다 뒤쪽 글자가 바뀌어 파일 경로만 본다. */
export function photoPathOf(imageUrl: string): string {
  return isDataUrl(imageUrl) ? imageUrl : new URL(imageUrl, "http://localhost").pathname;
}

export function rememberUploaded(serverUrl: string, dataUrl: string): void {
  uploaded.set(photoPathOf(serverUrl), dataUrl);
  for (const path of uploaded.keys()) {
    if (uploaded.size <= MAX) break;
    uploaded.delete(path); // 오래된 것부터
  }
}

/** 방금 올린 사진이면 올리기 전의 data URL로 바꾼다. 다시 내려받지 않고, 미리 만들던 3D와도 이어진다. */
export function toOriginals(images: PetImage[]): PetImage[] {
  return images.map((image) => ({ ...image, imageUrl: uploaded.get(photoPathOf(image.imageUrl)) ?? image.imageUrl }));
}
