"use client";

import { useState } from "react";
import Link from "next/link";
import { useMockSession } from "@/features/auth/hooks/useMockSession";

export function ShopHeader({ query = "" }) {
  const { session, pets, activePet, logout, selectActivePet } = useMockSession();
  const [petMenuOpen, setPetMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 md:h-[76px] w-full bg-white">
      <div className="mx-auto flex h-full max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 md:flex-nowrap md:gap-4 md:px-6 md:py-0 xl:px-[120px]">
        <Link href="/" className="flex shrink-0 items-center gap-[11px]">
          <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-brand">
            <img
              src="/figma-1223/logo-star.svg"
              alt=""
              width={20}
              height={20}
            />
          </span>
          <span className="text-base lg:text-[22px] font-black tracking-[-0.03em] text-brand">
            이렇개 딱맞냥
          </span>
        </Link>

        <form action="/products" role="search" className="order-last flex h-10 w-full md:order-none md:h-[46px] md:max-w-[584px] md:min-w-0 md:flex-1 items-center gap-2.5 rounded-[10px] border border-surface-border bg-[#f8f4f0] px-[13px]">
          <button type="submit" aria-label="검색">
            <img src="/figma-1223/icon-search.svg" alt="" width={22} height={22} />
          </button>
          <input key={query} type="search" name="q" defaultValue={query} aria-label="상품 검색"
            placeholder="상품명이나 브랜드를 검색해 보세요" className="min-w-0 flex-1 text-sm" />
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
