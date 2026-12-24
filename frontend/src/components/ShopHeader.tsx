"use client";

import Link from "next/link";
import { CartLink } from "./CartLink";
import { usePathname } from "next/navigation";
import { PawIcon } from "./icons";
import { MyMenu } from "./MyMenu";
import { NotificationMenu } from "./NotificationMenu";
import { PetMenu } from "./PetMenu";

export function ShopHeader({ query = "" }) {
  const pathname = usePathname();
  const showAiSearch = pathname !== "/pet-agent";

  return (
    <header className="sticky top-0 z-30 md:h-[76px] w-full bg-white">
      <div className="mx-auto flex h-full max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 md:flex-nowrap md:gap-4 md:px-6 md:py-0 xl:px-[120px]">
        <Link href="/" className="flex shrink-0 items-center gap-[11px]">
          <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-brand">
            <PawIcon className="w-[22px] text-white" />
          </span>
          <span className="text-base lg:text-[22px] font-black tracking-[-0.035em] text-brand">
            이렇개딱맞냥
          </span>
        </Link>

        <form action="/products" role="search" className="order-last flex h-10 w-full md:order-none md:h-[46px] md:max-w-[584px] md:min-w-0 md:flex-1 items-center gap-2.5 rounded-[10px] border border-surface-border bg-[#f8f4f0] pl-[13px] pr-[9px]">
          <button type="submit" aria-label="검색" className="shrink-0">
            <img src="/figma-1223/icon-search.svg" alt="" width={22} height={22} />
          </button>
          <input key={query} type="search" name="q" defaultValue={query} aria-label="상품 검색"
            placeholder="상품명이나 브랜드를 검색해 보세요" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          {showAiSearch && (
            <Link
              href="/pet-agent"
              className="flex h-[28px] shrink-0 items-center gap-1.5 rounded-[6px] bg-[#f3e7de] px-2 text-[12px] font-bold text-brand transition hover:bg-brand-soft"
            >
              <span className="flex size-[18px] items-center justify-center rounded-[6px] bg-brand">
                <img src="/figma-1223/logo-star.svg" alt="" width={10} height={10} />
              </span>
              <span>AI 검색</span>
            </Link>
          )}
        </form>

        <nav aria-label="내 메뉴" className="ml-auto flex shrink-0 items-center gap-3 text-[13px] font-bold text-foreground lg:gap-5">
          <PetMenu />
          <NotificationMenu />
          <MyMenu />
          <CartLink />
        </nav>
      </div>
    </header>
  );
}
