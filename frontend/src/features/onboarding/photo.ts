const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export function validateOnboardingPhoto(file: File): string | null {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
    return "JPG, PNG, WEBP 사진만 올릴 수 있어요.";
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return "2MB보다 작은 사진을 골라 주세요.";
  }
  return null;
}

export function readOnboardingPhotoAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("사진을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}
