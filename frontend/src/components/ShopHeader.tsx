"use client";

import Form from "next/form";
import Link from "next/link";
import { CartLink } from "./CartLink";
import { Logo } from "./Logo";
import { MyMenu } from "./MyMenu";
import { NotificationMenu } from "./NotificationMenu";
import { PetMenu } from "./PetMenu";

/** isText: 콩이 화면, 마이페이지, 아이 프로필에서 쓰는, 검색창 없이 글자 메뉴만 있는 모양 */
export function ShopHeader({ query = "", isText = false }) {
  if (isText) return <TextHeader />;

  return (
    <header className="sticky top-0 z-40 md:h-[76px] w-full bg-white">
      <div className="mx-auto flex h-full max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 md:flex-nowrap md:gap-4 md:px-6 md:py-0 xl:px-[120px]">
        <Logo />

        <Form action="/products" role="search" className="order-last flex h-10 min-w-0 grow basis-[calc(100%-144px)] md:order-none md:basis-0 md:h-[46px] md:max-w-[584px] md:flex-1 items-center gap-2.5 rounded-[10px] border border-surface-border bg-[#f8f4f0] pl-[13px] pr-[9px]">
          <button type="submit" aria-label="검색" className="shrink-0">
            <img src="/figma-1223/icon-search.svg" alt="" width={22} height={22} />
          </button>
          <input key={query} type="search" name="q" defaultValue={query} aria-label="상품 검색"
            placeholder="상품명이나 브랜드를 검색해 보세요" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          <Link
            href="/pet-agent"
            className="flex h-[28px] shrink-0 items-center gap-1.5 rounded-[6px] bg-[#f3e7de] px-2 text-[12px] font-bold text-brand transition hover:bg-brand-soft"
          >
            <span className="flex size-[18px] items-center justify-center rounded-[6px] bg-brand">
              <img src="/figma-1223/logo-star.svg" alt="" width={10} height={10} />
            </span>
            <span>AI 검색</span>
          </Link>
        </Form>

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

/** 배경이 비치므로, 쓰는 화면이 이 높이(108px, md부터 76px)만큼 위로 올려 배경색을 채운다. */
function TextHeader() {
  return (
    <header className="relative z-40 h-[108px] w-full md:h-[76px]">
      <div className="mx-auto flex h-full max-w-[1440px] flex-wrap content-center items-center justify-between gap-x-1 px-4 sm:px-6 md:flex-nowrap xl:px-[120px]">
        <Logo />
        <Link href="/shop" className="flex min-h-11 items-center rounded-full px-3 text-[15px] font-semibold whitespace-nowrap text-foreground hover:bg-white/60 max-md:-mr-3 md:ml-auto md:px-4">
          쇼핑몰로 가기
        </Link>
        <nav aria-label="내 메뉴" className="flex items-center gap-1 text-[15px] font-semibold whitespace-nowrap text-foreground max-md:w-full max-md:justify-between max-md:[&>:first-child]:-ml-3 max-md:[&>:first-child]:min-w-0 [&>:last-child]:shrink-0">
          <PetMenu isText />
          <MyMenu isText />
          <CartLink isText />
        </nav>
      </div>
    </header>
  );
}
