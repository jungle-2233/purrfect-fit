"use client";

import Image from "next/image";
import { useRef } from "react";
import { PHOTO_TYPES } from "../photo";
import { Card, ErrorText } from "@/components/Card";

type Props = { photoUrl: string | null; name: string; error?: string; onPick: (file: File) => void };

export function PhotoCard({ photoUrl, name, error, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <Card title="강아지 사진">
      <div className="relative flex h-48 items-center justify-center overflow-hidden rounded-[14px] bg-(--notice)">
        {photoUrl ? (
          <Image src={photoUrl} alt={`${name || "강아지"} 사진`} fill unoptimized className="object-contain" />
        ) : (
          <p className="text-[13px] text-(--sub)">아직 사진이 없어요</p>
        )}
      </div>
      <p className="mt-2.5 mb-3 text-[13px] text-(--sub)">메인 화면에 보일 모습을 만들 때 이 사진을 써요</p>
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES.join(",")}
        aria-label="강아지 사진 고르기"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = ""; // 같은 사진을 다시 골라도 동작하게 한다.
        }}
      />
      <button
        id="photoUrl"
        type="button"
        onClick={() => input.current?.click()}
        className="mb-1 h-[42px] cursor-pointer rounded-[14px] border border-(--brand) bg-white text-sm font-bold"
      >
        {photoUrl ? "사진 바꾸기" : "사진 올리기"}
      </button>
      <ErrorText id="photoUrl-error">{error}</ErrorText>
    </Card>
  );
}
