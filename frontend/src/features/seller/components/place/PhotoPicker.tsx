import type { ChangeEvent } from "react";
import { PHOTO_TYPES } from "@/lib/photo";

type Props = { label: string; className: string; isDisabled: boolean; onPick: (photo: File) => void; children: string };

/** 사진 한 장을 고르는 버튼. label은 화면을 읽어 주는 이름이다. */
export function PhotoPicker({ label, className, isDisabled, onPick, children }: Props) {
  function pick(event: ChangeEvent<HTMLInputElement>) {
    const photo = event.target.files?.[0];
    event.target.value = ""; // 같은 사진을 다시 고를 수 있게 비운다
    if (photo) onPick(photo);
  }

  return (
    <label className={`${className} has-focus-visible:outline-2 has-focus-visible:outline-(--brand) ${isDisabled ? "pointer-events-none opacity-50" : ""}`}>
      <span aria-hidden>{children}</span>
      <input type="file" aria-label={label} accept={PHOTO_TYPES.join(",")} disabled={isDisabled} onChange={pick} className="sr-only" />
    </label>
  );
}
