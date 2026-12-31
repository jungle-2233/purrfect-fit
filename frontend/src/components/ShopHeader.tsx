"use client";

import Form from "next/form";
import Link from "next/link";
import { CartLink } from "./CartLink";
import { CommunityLink } from "./CommunityLink";
import { StoreIcon } from "./icons";
import { Logo } from "./Logo";
import { MyMenu } from "./MyMenu";
import { NotificationMenu } from "./NotificationMenu";
import { PenpalLink } from "./PenpalLink";
import { PetMenu } from "./PetMenu";

/** isText: 검색창 없이 배경이 비치는 모양. app/(text-header)/layout.tsx에서 한 번만 붙인다. */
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
          <CommunityLink />
          <PenpalLink />
          <NotificationMenu />
          <MyMenu />
          <CartLink />
        </nav>
      </div>
    </header>
  );
}

/** 배경이 비치므로, 쓰는 화면이 이 높이(76px)만큼 위로 올려 배경색을 채운다. */
function TextHeader() {
  return (
    <header className="relative z-40 h-[76px] w-full">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between px-4 sm:px-6 xl:px-[120px]">
        <Logo isCompact />
        <nav aria-label="내 메뉴" className="flex items-center text-[15px] font-semibold whitespace-nowrap text-foreground md:gap-1">
          <Link href="/shop" aria-label="쇼핑몰로 가기" title="쇼핑몰로 가기" className="grid h-11 w-9 place-items-center rounded-full hover:bg-white/60 md:w-11">
            <StoreIcon className="size-[22px] text-brand" />
          </Link>
          <CommunityLink isText />
          <PenpalLink isText />
          <NotificationMenu isText />
          <MyMenu isText />
          <CartLink isText />
        </nav>
      </div>
    </header>
  );
}
