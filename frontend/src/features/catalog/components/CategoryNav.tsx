"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CATEGORY_MENU_GROUPS, TOP_CATEGORIES } from "../categoryMenu";

const MEGA_MENU_ID = "category-mega-menu";

function buildSubcategoryHref(category: string, query?: string) {
  return {
    pathname: "/products",
    query: { category, ...(query ? { q: query } : {}) },
  };
}

function CategoryMegaMenu({
  active,
  query,
  showHomeShortcuts,
  onClose,
}: {
  active: string;
  query: string;
  showHomeShortcuts: boolean;
  onClose: () => void;
}) {
  return (
    <div
      id={MEGA_MENU_ID}
      role="region"
      aria-label="전체 카테고리 메뉴"
      className="absolute left-0 right-0 top-full z-30 border-b border-surface-border bg-white shadow-pawfit-sm"
    >
      <div className="mx-auto max-h-[calc(100vh-140px)] max-w-[1440px] overflow-y-auto px-3 py-6 md:px-6 xl:px-[120px]">
        <div className="grid grid-cols-2 gap-x-8 gap-y-7 md:grid-cols-4">
          {CATEGORY_MENU_GROUPS.map((group) => (
            <div key={group.category} className="min-w-0">
              <Link
                href={buildSubcategoryHref(group.category)}
                onClick={onClose}
                className={`mb-2.5 block border-b border-surface-border pb-2 text-sm font-black transition hover:text-brand ${
                  active === group.category && !query ? "text-safe" : "text-foreground"
                }`}
              >
                {group.category}
              </Link>

              <ul className="space-y-1">
                {group.items.map((item) => {
                  const isItemActive =
                    !showHomeShortcuts &&
                    active === group.category &&
                    (item.query ? query === item.query : !query);

                  return (
                    <li key={item.label}>
                      <Link
                        href={buildSubcategoryHref(group.category, item.query)}
                        onClick={onClose}
                        className={`block rounded-md px-1.5 py-1 text-[13px] transition hover:bg-surface hover:text-brand ${
                          isItemActive
                            ? "bg-surface-muted font-bold text-foreground"
                            : "font-medium text-[#332a26]"
                        }`}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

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
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [menuOpen]);

  const buildCategoryHref = (category?: string) => ({
    pathname: "/products",
    query: { ...(query && { q: query }), ...(category && { category }) },
  });

  return (
    <nav
      ref={navRef}
      aria-label="쇼핑몰 카테고리"
      className="relative z-30 border-y border-surface-border bg-white md:sticky md:top-[76px]"
    >
      <div className="mx-auto flex h-[48px] max-w-[1440px] items-center justify-between gap-4 px-3 md:px-6 xl:px-[120px]">
        <div className="flex min-w-0 items-center gap-4 overflow-x-auto">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls={MEGA_MENU_ID}
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap py-2.5 text-[13px] font-bold transition hover:text-brand focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/40 lg:text-sm ${
              menuOpen ? "text-brand" : "text-foreground"
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>전체 카테고리</span>
          </button>

          <span className="h-4 w-px shrink-0 bg-surface-border" aria-hidden="true" />

          <div className="flex shrink-0 items-center gap-4 text-[13px] font-semibold text-[#332a26] lg:gap-5 lg:text-sm">
            {TOP_CATEGORIES.map((group) => (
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
        <CategoryMegaMenu
          active={active}
          query={query}
          showHomeShortcuts={showHomeShortcuts}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </nav>
  );
}
