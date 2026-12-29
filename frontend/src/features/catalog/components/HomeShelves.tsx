"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadHomeShelves, type Shelves } from "../homeShelves";
import { HomeBestSection } from "./HomeBestSection";
import { HomeProductCard } from "./HomeProductCard";

export function HomeShelves() {
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState<{ attempt: number; data: Shelves | null }>();
  useEffect(() => {
    let ignore = false;
    loadHomeShelves().catch(() => null).then(data => {
      if (!ignore) setLoaded({ attempt, data });
    });
    return () => { ignore = true; };
  }, [attempt]);

  if (loaded?.attempt !== attempt) return <p className="p-10 text-center" role="status">상품을 불러오고 있어요.</p>;
  if (!loaded.data) return (
    <p role="alert" className="p-10 text-center">상품을 불러오지 못했어요.{" "}
      <button type="button" className="underline" onClick={() => retry(attempt + 1)}>다시 시도</button>
    </p>
  );
  const { best, foodSnacks, latest } = loaded.data;
  if (!latest.length) return <p className="p-10 text-center">아직 등록된 상품이 없어요.</p>;
  return (
    <>
      <HomeBestSection best={best} />

      <section id="food-snack" className="scroll-mt-[98px] border-t border-[#f1eeec] bg-white py-14 md:scroll-mt-[126px]">
        <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
                사료·간식 둘러보기
              </h2>
              <p className="mt-1 text-[14px] text-[#786b63]">
                상품별 가격과 후기를 비교해 보세요.
              </p>
            </div>
            <Link
              href="/products?category=간식"
              className="text-[13px] font-bold text-[#332a26] hover:underline"
            >
              간식 더보기 ›
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
            {!foodSnacks.length && <p>등록된 사료·간식이 없어요.</p>}
            {foodSnacks.map((product) => (
              <HomeProductCard key={product.productId} product={product} />
            ))}
          </div>
        </div>
      </section>

      <section id="popular" className="scroll-mt-[98px] border-t border-[#f1eeec] bg-white py-14 md:scroll-mt-[126px]">
        <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
                새로 들어온 상품
              </h2>
              <p className="mt-1 text-[14px] text-[#786b63]">
                최근 등록된 상품을 만나 보세요.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
            {latest.map((product) => (
              <HomeProductCard key={product.productId} product={product} />
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
