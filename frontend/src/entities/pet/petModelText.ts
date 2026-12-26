/** 3D를 만들지 못한 이유를 보호자에게 알리는 문구 */
export function failureText(reason: string | null): string {
  if (reason === "no_dog") return "사진에서 강아지를 찾지 못했어요.";
  if (reason === "bad_photo") return "사진을 열지 못했어요.";
  return "내 강아지를 만들지 못했어요.";
}
