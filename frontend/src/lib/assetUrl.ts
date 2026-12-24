const ABSOLUTE_URL_PATTERN = /^(https?:|data:|blob:)/i;

// S3/CloudFront 전환 시 NEXT_PUBLIC_ASSET_BASE_URL만 지정하면 UI 수정 없이 전환된다.
// 비어 있으면 로컬 public/ 정적 경로를 그대로 사용한다.
export function resolveAssetUrl(assetPathOrUrl: string): string {
  const trimmed = assetPathOrUrl.trim();
  if (!trimmed) {
    return "";
  }

  if (ABSOLUTE_URL_PATTERN.test(trimmed)) {
    return trimmed;
  }

  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const baseUrl = (process.env.NEXT_PUBLIC_ASSET_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!baseUrl) {
    return normalizedPath;
  }

  return `${baseUrl}${normalizedPath}`;
}
