"use client";

import { useEffect, useState } from "react";
import { AssetImage } from "@/components/AssetImage";

/** 아직 올리지 않은 사진을 보여 준다. */
export function LocalPhoto({ photo, alt, className = "size-full object-cover" }: { photo: File; alt: string; className?: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(photo);
    const timer = setTimeout(() => setUrl(next));
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(next);
    };
  }, [photo]);
  return url ? <AssetImage src={url} alt={alt} className={className} /> : null;
}
