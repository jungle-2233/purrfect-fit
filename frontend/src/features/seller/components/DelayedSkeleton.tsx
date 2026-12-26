"use client";

import { useEffect, useState, type ReactNode } from "react";

const DEFAULT_SKELETON_DELAY_MS = 180;

/**
 * 빠른 응답(기본 180ms 미만)에서 스켈레톤이 번쩍이는 현상을 막는다.
 * 지연 시간이 지난 뒤에도 로딩 중일 때만 children을 렌더한다.
 */
export function DelayedSkeleton({
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  children,
}: {
  delayMs?: number;
  children: ReactNode;
}) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      setIsVisible(true);
    }, Math.max(0, delayMs));

    return () => {
      window.clearTimeout(timerId);
    };
  }, [delayMs]);

  if (!isVisible) return null;

  return <>{children}</>;
}
