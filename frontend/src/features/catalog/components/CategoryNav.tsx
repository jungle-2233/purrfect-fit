"use client";

import { useState } from "react";
import Link from "next/link";

const CATEGORY_ITEMS = ["사료", "간식", "의류·하네스", "산책·외출", "생활용품"];
const ALL_MENU_ITEMS = [...CATEGORY_ITEMS, "기획전"];

export function CategoryNav({
  active = "",
  query = "",
  showHomeShortcuts = false,
}: {
  active?: string;
  query?: string;
  showHomeShortcuts?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  const buildCategoryHref = (category?: string) => ({
    pathname: "/products",
    query: { ...(query && { q: query }), ...(category && { category }) },
  });

  return (
    <nav aria-label="쇼핑몰 카테고리" className="relative border-y border-surface-border bg-white">
      <div className="mx-auto flex h-[48px] max-w-[1440px] items-center justify-between gap-4 px-3 md:px-6 xl:px-[120px]">
        <div className="flex min-w-0 items-center gap-5 overflow-x-auto">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap py-2.5 text-sm font-bold transition hover:text-brand ${
              active === "" && !showHomeShortcuts ? "text-safe" : "text-foreground"
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>전체 카테고리</span>
          </button>

          <span className="h-4 w-px shrink-0 bg-surface-border" aria-hidden="true" />

          <div className="flex shrink-0 items-center gap-6 text-sm font-semibold text-[#332a26]">
            {CATEGORY_ITEMS.map((group) => (
              <Link
                key={group}
                href={buildCategoryHref(group)}
                aria-current={active === group ? "page" : undefined}
                className="shrink-0 whitespace-nowrap border-b-2 border-transparent py-[13px] transition hover:text-safe aria-[current]:border-safe aria-[current]:font-bold aria-[current]:text-safe"
              >
                {group}
              </Link>
            ))}
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-5 text-[13px] font-semibold text-[#6f625a] sm:flex">
          {showHomeShortcuts ? (
            <>
              <a href="#best" className="hover:text-foreground">베스트</a>
              <a href="#exhibitions" className="hover:text-foreground">기획전</a>
              <a
                href="#for-pet"
                className="flex items-center gap-1 rounded-full border border-[#e3d2c2] bg-personalized px-2.5 py-1 text-brand transition hover:bg-background"
              >
                <span className="text-[10px]">✦</span>
                맞춤추천
              </a>
            </>
          ) : (
            <Link
              href={buildCategoryHref("기획전")}
              aria-current={active === "기획전" ? "page" : undefined}
              className="border-b-2 border-transparent py-[13px] transition hover:text-safe aria-[current]:border-safe aria-[current]:font-bold aria-[current]:text-safe"
            >
              기획전
            </Link>
          )}
        </div>
      </div>

      {menuOpen && (
        <div
          role="menu"
          className="absolute left-0 right-0 top-full z-30 border-b border-surface-border bg-white shadow-pawfit-sm"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-3 py-3 text-sm md:px-6 xl:px-[120px]">
            <Link
              role="menuitem"
              href={buildCategoryHref()}
              onClick={() => setMenuOpen(false)}
              className={`rounded-full border px-3.5 py-1.5 font-bold transition ${
                active === ""
                  ? "border-safe bg-safe-soft text-safe"
                  : "border-surface-border bg-white text-foreground hover:border-brand"
              }`}
            >
              전체 상품
            </Link>
            {ALL_MENU_ITEMS.map((group) => (
              <Link
                key={group}
                role="menuitem"
                href={buildCategoryHref(group)}
                onClick={() => setMenuOpen(false)}
                className={`rounded-full border px-3.5 py-1.5 font-semibold transition ${
                  active === group
                    ? "border-safe bg-safe-soft text-safe"
                    : "border-surface-border bg-white text-[#332a26] hover:border-brand"
                }`}
              >
                {group}
              </Link>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}
