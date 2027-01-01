/** 3D를 만들지 못한 이유를 보호자에게 알리는 문구 */
export function failureText(reason: string | null): string {
  if (reason === "no_dog") return "사진에서 강아지를 찾지 못했어요.";
  if (reason === "bad_photo") return "사진을 열지 못했어요.";
  return "3D를 만들지 못했어요.";
}

/** 같은 사진으로는 다시 해도 만들 수 없어 사진을 바꿔야 하는 까닭인지 */
export const needsNewPhoto = (reason: string): boolean => reason === "no_dog" || reason === "bad_photo";
