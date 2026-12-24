"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";
import { PawIcon } from "./icons";

export function ShopHeader({ query = "" }) {
  const { session, pets, activePet, logout, selectActivePet } = useMockSession();
  const pathname = usePathname();
  const [petMenuOpen, setPetMenuOpen] = useState(false);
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

        <nav className="ml-auto flex shrink-0 items-center gap-2 text-[13px] lg:gap-5 font-bold text-foreground">
          <div className="relative">
            <button
              type="button"
              onClick={() => setPetMenuOpen((prev) => !prev)}
              className="flex items-center gap-[7px] rounded-full py-1 hover:opacity-80"
            >
              <img
                src="/figma-1223/kong-avatar.png"
                alt=""
                width={30}
                height={30}
                className="size-[30px] rounded-full object-cover"
              />
              <span className="sr-only lg:not-sr-only">
                {activePet ? `내 반려동물 (${activePet.name})` : "내 반려동물"}
              </span>
            </button>

            {petMenuOpen && (
              <div className="shadow-pawfit absolute right-0 top-[44px] z-40 w-48 rounded-2xl border border-surface-border bg-white p-2 text-xs font-medium">
                {session ? (
                  <>
                    {pets.map((pet) => (
                      <button
                        key={pet.petId}
                        type="button"
                        onClick={() => {
                          selectActivePet(pet.petId);
                          setPetMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-surface-muted ${
                          activePet?.petId === pet.petId ? "bg-brand-soft/60 font-bold" : ""
                        }`}
                      >
                        <span>{pet.name}</span>
                        <span className="text-foreground-muted">{pet.breed}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        selectActivePet(null);
                        setPetMenuOpen(false);
                      }}
                      className="w-full rounded-xl px-3 py-2 text-left text-foreground-muted hover:bg-surface-muted"
                    >
                      선택 안 함
                    </button>
                    <Link
                      href="/dog-profile"
                      onClick={() => setPetMenuOpen(false)}
                      className="mt-1 block border-t border-surface-border px-3 pt-2 pb-1 text-center font-bold text-brand hover:underline"
                    >
                      프로필 관리 ›
                    </Link>
                  </>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setPetMenuOpen(false)}
                    className="block rounded-xl px-3 py-2 text-center font-bold text-brand hover:bg-surface-muted"
                  >
                    로그인하고 선택하기
                  </Link>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="flex items-center gap-1.5 hover:opacity-80"
          >
            <img
              src="/figma-1223/icon-bag.svg"
              alt=""
              width={22}
              height={22}
            />
            <span className="sr-only lg:not-sr-only">장바구니</span>
          </button>

          {session ? (
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 hover:opacity-80"
            >
              <img
                src="/figma-1223/icon-user.svg"
                alt=""
                width={20}
                height={20}
              />
              <span>로그아웃</span>
            </button>
          ) : (
            <Link href="/login" className="flex items-center gap-1.5 hover:opacity-80">
              <img
                src="/figma-1223/icon-user.svg"
                alt=""
                width={20}
                height={20}
              />
              <span>로그인</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
