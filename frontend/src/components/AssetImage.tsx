"use client";

import { useState } from "react";
import { resolveAssetUrl } from "@/lib/assetUrl";

export interface AssetImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  loading?: "eager" | "lazy";
  fetchPriority?: "high" | "low" | "auto";
  fallbackSrc?: string;
}

const DEFAULT_FALLBACK_SVG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
      <rect width="240" height="240" fill="#f3efec"/>
      <circle cx="120" cy="108" r="24" fill="#d9cfc8"/>
      <rect x="76" y="144" width="88" height="12" rx="6" fill="#d9cfc8"/>
    </svg>`,
  );

// S3/외부 URL 전환 및 로드 실패(404·만료된 signed URL 등) fallback을 한 곳에서 처리한다.
export function AssetImage({
  src,
  alt,
  className = "",
  width,
  height,
  loading = "lazy",
  fetchPriority,
  fallbackSrc,
}: AssetImageProps) {
  const resolved = resolveAssetUrl(src ?? "");
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const effectiveSrc =
    !resolved || failedSrc === resolved
      ? resolveAssetUrl(fallbackSrc ?? "") || DEFAULT_FALLBACK_SVG
      : resolved;
  const markFailed = () => {
    if (resolved && effectiveSrc === resolved && failedSrc !== resolved) setFailedSrc(resolved);
  };

  return (
    <img
      ref={(image) => {
        // 서버에서 그린 이미지가 hydration 전에 실패했을 수도 있다.
        if (image?.complete && image.naturalWidth === 0) markFailed();
      }}
      src={effectiveSrc}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      fetchPriority={fetchPriority}
      onError={markFailed}
      className={className}
    />
  );
}
