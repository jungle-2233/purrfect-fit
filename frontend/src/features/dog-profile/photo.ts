export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

export function checkPhoto(file: File): string | null {
  if (!PHOTO_TYPES.includes(file.type)) {
    return "JPG, PNG, WEBP 사진만 올릴 수 있어요.";
  }
  return file.size > MAX_BYTES ? "2MB보다 작은 사진을 골라 주세요." : null;
}

export function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
