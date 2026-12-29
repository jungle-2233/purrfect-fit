import type { ReactNode } from "react";

/** 3D 강아지 칸 아래쪽에 띄우는, 기다리는 동안의 문구 */
export function LoadingNote({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <p
      role="status"
      className={`shadow-pawfit-sm absolute bottom-[12px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[15px] bg-white px-[13px] py-[5px] text-[12px] font-medium text-foreground-muted ${className}`}
    >
      {children}
    </p>
  );
}
