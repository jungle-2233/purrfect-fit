"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { HOME_BANNERS, type HomeBannerSlide } from "../homeData";

const RING_SLIDES = [...HOME_BANNERS, ...HOME_BANNERS, ...HOME_BANNERS];
const SLIDE_COUNT = HOME_BANNERS.length;
const SLIDE_GAP_PX = 16;

function BannerSlide({ slide }: { slide: HomeBannerSlide }) {
  const isLight = slide.theme === "light";
  const textCls = isLight ? "text-[#1f1917]" : "text-white";
  const subCls = isLight ? "text-[#5c4e46]" : "text-white/85";
  const pillCls = isLight
    ? "border-[#4a2f27]/40 bg-white/55 text-[#1f1917] hover:bg-white"
    : "border-white/60 bg-white/10 text-white hover:bg-white/25";
  const arrowBg = isLight ? "bg-[#1f1917] text-white" : "bg-white text-[#1f1917]";
  const alignCls =
    slide.align === "left"
      ? "items-start px-8 text-left sm:px-14"
      : "items-center px-6 text-center";

  return (
    <Link
      href={slide.href}
      className="group relative block h-[220px] shrink-0 basis-[88vw] overflow-hidden rounded-[16px] sm:h-[310px] sm:basis-[min(80vw,960px)] lg:h-[360px]"
    >
      <AssetImage
        src={slide.imageSrc}
        alt={slide.eyebrow}
        loading="eager"
        className="size-full object-cover transition duration-500 group-hover:scale-[1.02]"
      />
      <div className={`absolute inset-0 flex flex-col justify-center ${alignCls}`}>
        <span className={`text-[12px] font-bold tracking-[0.03em] sm:text-[13px] ${subCls}`}>
          {slide.eyebrow}
        </span>
        <h2 className={`mt-2 text-[26px] font-black leading-[1.18] tracking-[-0.03em] sm:text-[38px] ${textCls}`}>
          {slide.titleLines.map((line, i) => (
            <span key={line}>
              {i > 0 && <br />}
              {line}
            </span>
          ))}
        </h2>
        {slide.sub && (
          <p className={`mt-2 hidden text-[14px] font-medium sm:block ${subCls}`}>
            {slide.sub}
          </p>
        )}
        <span className={`mt-4 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-[13px] font-bold transition sm:mt-5 ${pillCls}`}>
          {slide.cta}
          <span className={`flex size-[18px] items-center justify-center rounded-full text-[11px] ${arrowBg}`}>
            ›
          </span>
        </span>
      </div>
    </Link>
  );
}

export function HomeBannerCarousel() {
  const [trackPos, setTrackPos] = useState(SLIDE_COUNT);
  const [animate, setAnimate] = useState(true);
  const [autoplay, setAutoplay] = useState(true);
  const [translatePx, setTranslatePx] = useState<number | null>(null);
  const [slideWidth, setSlideWidth] = useState(960);

  useEffect(() => {
    const updateLayout = () => {
      const vw = window.innerWidth;
      const nextWidth = vw <= 640 ? vw * 0.88 : Math.min(vw * 0.8, 960);
      setSlideWidth(nextWidth);
      setTranslatePx(trackPos * (nextWidth + SLIDE_GAP_PX) - (vw - nextWidth) / 2);
    };

    updateLayout();
    window.addEventListener("resize", updateLayout);
    return () => window.removeEventListener("resize", updateLayout);
  }, [trackPos]);

  useEffect(() => {
    if (!autoplay) {
      return;
    }

    const timer = window.setInterval(() => {
      setAnimate(true);
      setTrackPos((prev) => prev + 1);
    }, 4800);

    return () => window.clearInterval(timer);
  }, [autoplay]);

  const handleTransitionEnd = () => {
    if (trackPos >= SLIDE_COUNT * 2) {
      setAnimate(false);
      setTrackPos((prev) => prev - SLIDE_COUNT);
    } else if (trackPos < SLIDE_COUNT) {
      setAnimate(false);
      setTrackPos((prev) => prev + SLIDE_COUNT);
    }
  };

  const step = (delta: number) => {
    setAnimate(true);
    setTrackPos((prev) => prev + delta);
  };

  const logicalIndex = ((trackPos % SLIDE_COUNT) + SLIDE_COUNT) % SLIDE_COUNT;

  return (
    <section id="exhibitions" aria-label="기획전 배너" className="scroll-mt-[98px] bg-white pb-4 pt-6 md:scroll-mt-[126px]">
      <div className="relative overflow-hidden">
        <div
          onTransitionEnd={handleTransitionEnd}
          className={`flex gap-4 ${animate ? "transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]" : ""}`}
          style={{
            transform:
              translatePx !== null
                ? `translateX(${-translatePx}px)`
                : `translateX(calc(-${trackPos} * (${slideWidth}px + ${SLIDE_GAP_PX}px) + 50% - ${slideWidth / 2}px))`,
          }}
        >
          {RING_SLIDES.map((slide, idx) => (
            <BannerSlide key={`${slide.id}-${idx}`} slide={slide} />
          ))}
        </div>

        <button
          type="button"
          onClick={() => step(-1)}
          aria-label="이전 기획전"
          className="absolute left-[calc(50%-min(40vw,480px)+14px)] top-1/2 z-20 flex size-[38px] -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-[2px] transition hover:bg-black/45 max-sm:left-[calc(6vw+8px)] max-sm:size-[32px]"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => step(1)}
          aria-label="다음 기획전"
          className="absolute right-[calc(50%-min(40vw,480px)+14px)] top-1/2 z-20 flex size-[38px] -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-[2px] transition hover:bg-black/45 max-sm:right-[calc(6vw+8px)] max-sm:size-[32px]"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>

        <div className="absolute bottom-3.5 right-[calc(50%-min(40vw,480px)+14px)] z-20 flex items-center gap-2 rounded-full bg-black/50 px-3 py-1 text-[12px] font-bold text-white backdrop-blur-[2px] max-sm:bottom-3 max-sm:right-[calc(6vw+8px)]">
          <span className="tabular-nums">
            {logicalIndex + 1} / {SLIDE_COUNT}
          </span>
          <button
            type="button"
            onClick={() => setAutoplay((prev) => !prev)}
            aria-label={autoplay ? "자동재생 정지" : "자동재생 시작"}
            className="text-[10px] opacity-90 hover:opacity-100"
          >
            {autoplay ? "❚❚" : "▶"}
          </button>
        </div>
      </div>
    </section>
  );
}
