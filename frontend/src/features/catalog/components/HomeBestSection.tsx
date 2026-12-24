"use client";

import { useState } from "react";
import Link from "next/link";
import { getBestProducts, HOME_BEST_TABS, type BestTabKey } from "../homeData";
import { HomeProductCard } from "./HomeProductCard";

export function HomeBestSection() {
  const [activeTab, setActiveTab] = useState<BestTabKey>("all");
  const items = getBestProducts(activeTab);

  return (
    <section id="best" className="scroll-mt-[98px] bg-white py-14 md:scroll-mt-[126px]">
      <div className="mx-auto max-w-[1280px] px-5 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[24px] font-black tracking-[-0.025em] text-[#1f1917] sm:text-[26px]">
              베스트 상품
            </h2>
            <p className="mt-1 text-[14px] text-[#786b63]">
              후기와 관심도가 높은 인기 상품을 모았어요.
            </p>
          </div>
          <Link href="/products" className="text-[13px] font-bold text-[#332a26] hover:underline">
            전체보기 ›
          </Link>
        </div>

        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {HOME_BEST_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`shrink-0 rounded-full border px-4 py-1.5 text-[13px] font-bold transition ${
                activeTab === tab.key
                  ? "border-[#221915] bg-[#221915] text-white"
                  : "border-[#e3dbd4] bg-white text-[#5c4e46] hover:border-brand"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 lg:gap-x-5">
          {items.map((product, idx) => (
            <HomeProductCard key={product.productId} product={product} rank={idx + 1} />
          ))}
        </div>
      </div>
    </section>
  );
}
