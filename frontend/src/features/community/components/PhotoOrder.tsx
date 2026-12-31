"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";

type Props = {
  photos: string[];
  shown: string;
  onShow: (photo: string) => void;
  onMove: (from: number, to: number) => void;
  /** 사진 뒤에 붙는 추가 버튼 */
  children: ReactNode;
};

/** 올릴 사진들. 끌거나 화살표 키로 순서를 바꾸고, 맨 앞이 대표 사진이다. */
export function PhotoOrder({ photos, shown, onShow, onMove, children }: Props) {
  const dragged = useRef<string | null>(null);

  function grab(event: PointerEvent<HTMLUListElement>) {
    const index = (event.target as Element).closest<HTMLElement>("[data-index]")?.dataset.index;
    if (index === undefined || event.button !== 0) return;
    dragged.current = photos[Number(index)];
    event.currentTarget.setPointerCapture(event.pointerId);
    onShow(dragged.current);
  }

  function drag({ clientX, clientY }: PointerEvent) {
    if (dragged.current === null) return;
    const over = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-index]")?.dataset.index;
    const from = photos.indexOf(dragged.current);
    if (over !== undefined && Number(over) !== from) onMove(from, Number(over));
  }

  return (
    <ul onPointerDown={grab} onPointerMove={drag} onLostPointerCapture={() => { dragged.current = null; }} onDragStart={(event) => event.preventDefault()}
      className="mt-2.5 grid max-w-[412px] grid-cols-5 gap-2">
      {photos.map((photo, index) => (
        <li key={photo}>
          <button type="button" data-index={index} aria-label={`${index + 1}번째 사진${index === 0 ? ", 대표 사진" : ""}`} aria-pressed={photo === shown}
            onClick={() => onShow(photo)}
            onKeyDown={({ key }) => {
              if (key === "ArrowLeft" && index > 0) onMove(index, index - 1);
              if (key === "ArrowRight" && index < photos.length - 1) onMove(index, index + 1);
            }}
            className="relative block aspect-square w-full cursor-grab touch-none overflow-hidden rounded-[14px] border-[3px] border-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:cursor-grabbing aria-pressed:border-brand">
            <AssetImage src={photo} alt="" className="size-full rounded-[10px] object-cover" />
            {index === 0 && <span className="absolute bottom-1 left-1 rounded-lg bg-brand px-1.5 text-[11px] leading-[18px] font-bold text-white">대표</span>}
          </button>
        </li>
      ))}
      {children && <li>{children}</li>}
    </ul>
  );
}
