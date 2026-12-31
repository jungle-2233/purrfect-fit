import type { ReactNode } from "react";
import { PHOTO_TYPES } from "@/lib/photo";

type Props = { className: string; label?: string; multiple?: boolean; onPick: (files: File[]) => void; children: ReactNode };

/** 누르면 사진 고르는 창이 열리는 버튼 */
export function PhotoFileButton({ className, label, multiple, onPick, children }: Props) {
  return (
    <label className={`cursor-pointer has-disabled:cursor-default has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${className}`}>
      {children}
      <input type="file" aria-label={label} accept={PHOTO_TYPES.join(",")} multiple={multiple} className="sr-only"
        onChange={({ target }) => {
          const files = Array.from(target.files ?? []);
          target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
          onPick(files);
        }} />
    </label>
  );
}
