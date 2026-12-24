"use client";

import Image from "next/image";
import { useRef } from "react";
import { PHOTO_TYPES } from "../photo";
import { ErrorText } from "@/components/Card";
import { PawIcon } from "@/components/icons";

type Props = { photoUrl: string | null; name: string; error?: string; onPick: (file: File) => void };

export function PhotoCard({ photoUrl, name, error, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <section aria-label="강아지 사진" className="flex flex-wrap items-center gap-4 rounded-2xl border border-(--line) bg-white p-5">
      <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--notice)">
        {photoUrl ? (
          <Image src={photoUrl} alt={`${name || "강아지"} 사진`} fill unoptimized className="object-cover" />
        ) : (
          <PawIcon className="w-9 text-(--brand)" />
        )}
      </div>
      <div className="min-w-0 flex-1 basis-44">
        <h2 className="text-base font-bold">사진</h2>
        <p className="mt-1 text-[13px] text-(--sub)">
          {photoUrl ? "메인에서 만날 모습은 아직 만들어지지 않았어요." : "메인에서 만날 모습을 만들 때 이 사진을 써요."}
        </p>
        <ErrorText id="photoUrl-error">{error}</ErrorText>
      </div>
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
        className="h-[42px] cursor-pointer rounded-[14px] border border-(--brand) bg-white px-5 text-sm font-bold"
      >
        {photoUrl ? "사진 바꾸기" : "사진 올리기"}
      </button>
    </section>
  );
}
