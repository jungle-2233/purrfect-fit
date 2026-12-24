"use client";

import Image from "next/image";
import { useState } from "react";

const photos = [
  {src: "/catalog/kong.png", label: "콩이 예상 착샷", fit: "object-cover"},
  {src: "/catalog/vest.png", label: "패딩 조끼 정면", fit: "object-contain"},
  {src: "/catalog/vest.png", label: "앞지퍼와 넥라인", fit: "object-fill origin-top scale-[1.6] translate-y-[-25%]"},
];

function Guide() {
  return (
    <>
      <Image fill src="/catalog/guide.svg" alt="등, 목, 가슴 측정 위치" />
      {[
        ["left-[32%] top-[12%]", "등 31cm (+1cm)", "30cm"],
        ["right-[3%] top-[56%]", "목 26cm (+2cm)", "24cm"],
        ["left-[37%] bottom-[6%]", "가슴 41cm (+3cm)", "38cm"],
      ].map(([position, part, length]) => (
        <div key={part} className={`absolute ${position} w-[23%] rounded-lg border border-safe bg-white/95 py-[0.6%] text-center text-[2cqw] text-safe`}>
          <b>{part}</b><p className="text-[1.7cqw]">콩이 {length} · 딱 맞음</p>
        </div>
      ))}
      <div className="absolute bottom-[5%] left-[3%] flex gap-2 rounded-full bg-white px-2 py-1 text-[1.8cqw]">
        {["딱 맞음","짧음","꽉 낌"].map((label,i) => (
          <span key={label} className="flex items-center gap-1">
            <Image src={`/catalog/imgEllipse${i+1}.svg`} alt="" width={8} height={8} />{label}
          </span>
        ))}
      </div>
    </>
  );
}

export function VestGallery() {
  const [index, select] = useState(0);
  const [guide, toggle] = useState(true);
  const photo = photos[index];
  return (
    <div>
      <div className="relative aspect-[586/459] overflow-hidden rounded-2xl bg-[#fbf5ef] [container-type:inline-size]">
        <Image fill priority sizes="(min-width:768px) 586px, 100vw" src={photo.src} alt={photo.label} className={photo.fit} />
        {index === 0 && (
          <>
            {guide && <Guide />}
            <button type="button" aria-pressed={guide} onClick={() => toggle(!guide)}
              className="absolute left-[3%] top-[11%] flex items-center gap-1 rounded-full bg-safe px-2 py-1 text-[2cqw] text-white">
              <Image src="/catalog/imgEllipse.svg" alt="" width={7} height={7} />치수 가이드 {guide ? "ON" : "OFF"}
            </button>
          </>
        )}
        <span className="absolute left-[3%] top-[3%] rounded-full bg-white px-3 py-1 text-[2cqw] font-bold">{photo.label}</span>
        {[-1,1].map(dir => (
          <button type="button" key={dir} aria-label={dir < 0 ? "이전 사진" : "다음 사진"}
            onClick={() => select((index + dir + photos.length) % photos.length)}
            className={`absolute top-1/2 size-[7%] -translate-y-1/2 rounded-full bg-white text-[4cqw] leading-none ${dir < 0 ? "left-[3%]" : "right-[3%]"}`}>
            {dir < 0 ? "‹" : "›"}
          </button>
        ))}
        <span aria-live="polite" className="absolute bottom-[4%] right-[3%] rounded bg-white px-2 py-1 text-[2cqw]">{index+1} / 3</span>
      </div>
      <div className="my-3 flex gap-2">
        {photos.map((image,i) => (
          <button type="button" key={image.label} aria-pressed={i === index} onClick={() => select(i)}
            className="relative aspect-[4/3] w-1/5 overflow-hidden rounded-lg border-2 border-transparent bg-surface aria-pressed:border-safe">
            <Image src={image.src} alt={image.label} fill sizes="120px" className={image.fit} />
          </button>
        ))}
      </div>
      <p className="text-xs text-foreground-muted">예상 착샷은 색과 분위기를 보는 참고용이에요. 사이즈는 치수로 확인하세요.</p>
    </div>
  );
}
