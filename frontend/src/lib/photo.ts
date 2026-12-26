export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_GUIDE = "JPG, PNG, WEBP · 15MB 이하";
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_SIDE = 1280;
const QUALITY = 0.8;

/** 형식을 모르는 사진(type이 빈 값)은 막지 않는다. shrinkPhoto가 열어 보고 못 열면 실패한다. */
export function checkPhoto(file: File): string | null {
  if (file.type && !PHOTO_TYPES.includes(file.type)) {
    return "JPG, PNG, WEBP 사진만 올릴 수 있어요.";
  }
  return file.size > MAX_BYTES ? "15MB 이하인 사진을 골라 주세요." : null;
}

/** 긴 쪽을 1280px 이하로 줄인 크기. 작은 사진은 키우지 않는다. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, data] = dataUrl.split(",");
  return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: head.slice("data:".length).split(";")[0] });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  // 한꺼번에 넘기면 인자가 너무 많아 멈춘다
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${blob.type};base64,${btoa(text)}`;
}

/** 사진을 줄여 JPEG data URL로 만든다. 브라우저가 휴대폰 사진의 회전 정보를 반영해 바로 세워 그린다. */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const { width, height } = fitSize(photo.naturalWidth, photo.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("사진을 줄이지 못했어요.");
    context.fillStyle = "#fff"; // JPEG에는 투명이 없어 그대로 두면 검게 나온다
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(photo, 0, 0, width, height);
    const shrunk = canvas.toDataURL("image/jpeg", QUALITY);
    if (!shrunk.startsWith("data:image/jpeg")) throw new Error("사진을 줄이지 못했어요.");
    return shrunk;
  } finally {
    URL.revokeObjectURL(url);
  }
}
