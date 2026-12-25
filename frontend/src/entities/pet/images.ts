import type { DogProfile, PetImage, PetImageAngle } from "./types";

/** 사진 방향. 백엔드 PetImage.angle과 같은 값이다. 왼쪽과 오른쪽은 강아지 기준이다. */
export const PET_IMAGE_ANGLES: { angle: PetImageAngle; label: string }[] = [
  { angle: "front", label: "정면" },
  { angle: "left", label: "왼쪽" },
  { angle: "right", label: "오른쪽" },
  { angle: "back", label: "뒤" },
  { angle: "belly", label: "배" },
];

export function imageUrlOf(images: PetImage[], angle: PetImageAngle): string | null {
  return images.find((image) => image.angle === angle)?.imageUrl ?? null;
}

/** 한 방향의 사진을 넣거나 바꾼다. imageUrl이 null이면 지운다. */
export function setImage(images: PetImage[], angle: PetImageAngle, imageUrl: string | null): PetImage[] {
  const others = images.filter((image) => image.angle !== angle);
  return imageUrl === null ? others : [...others, { angle, imageUrl }];
}

/** 사진을 넣을 거면 정면이 꼭 있어야 한다. */
export function isFrontMissing(images: PetImage[]): boolean {
  return images.length > 0 && imageUrlOf(images, "front") === null;
}

/** 저장된 사진들. 방향을 나누기 전에 저장한 사진(photoUrl)은 정면으로 본다. */
export function imagesOf({ images, photoUrl }: Pick<DogProfile, "images" | "photoUrl">): PetImage[] {
  return photoUrl && imageUrlOf(images, "front") === null ? setImage(images, "front", photoUrl) : images;
}
