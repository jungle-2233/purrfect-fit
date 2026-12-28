import Link from "next/link";
import { ShopHeader } from "@/components/ShopHeader";
import { categoryName, listProducts } from "@/entities/product/api";
import { CATEGORY_MENU_GROUPS } from "../categoryMenu";
import type { Search } from "../types";
import { CategoryNav } from "./CategoryNav";
import { HomeFooter } from "./HomeFooter";
import { CatalogItems } from "./CatalogItems";

function buildListHref(category: string, query?: string) {
  return {
    pathname: "/products",
    query: { category, ...(query ? { q: query } : {}) },
  };
}

export async function ProductList({ search }: { search: Search & { sort?: string; page?: string } }) {
  const query = typeof search.q === "string" ? search.q.trim() : "";
  const category = typeof search.category === "string" ? categoryName(search.category) : "";
  const sort = search.sort === "priceAsc" || search.sort === "priceDesc" ? search.sort : "latest";
  const requested = typeof search.page === "string" ? Number(search.page) : 1;
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const tooLong = [...query].length > 100 || [...category].length > 50;
  const { items, total, pageSize } = tooLong
    ? { items: [], total: 0, pageSize: 20 }
    : await listProducts(query, category, sort, page);
  const pages = Math.ceil(total / pageSize);
  const href = (target: number, order: string = sort) => ({
    pathname: "/products", query: { category, q: query, page: target, sort: order },
  });

  const activeGroup = CATEGORY_MENU_GROUPS.find((group) => group.category === category);
  const activeSubItem = activeGroup?.items.find((item) => item.query === query);

  const heading = activeSubItem
    ? activeSubItem.label
    : query
      ? `‘${query}’ 검색 결과`
      : category || "전체 상품";

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#1f1917]">
      <ShopHeader query={query} />
      <CategoryNav active={category} query={query} />

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 py-10 lg:px-8">
        <nav aria-label="현재 위치" className="mb-3 flex flex-wrap items-center gap-1.5 text-[12px] text-[#8b7e76]">
          <Link href="/" className="hover:text-foreground hover:underline">
            홈
          </Link>
          <span aria-hidden="true">›</span>
          {category ? (
            activeSubItem ? (
              <>
                <Link
                  href={buildListHref(category)}
                  className="hover:text-foreground hover:underline"
                >
                  {category}
                </Link>
                <span aria-hidden="true">›</span>
                <span className="font-semibold text-[#332a26]">{activeSubItem.label}</span>
              </>
            ) : (
              <span className="font-semibold text-[#332a26]">{category}</span>
            )
          ) : (
            <span className="font-semibold text-[#332a26]">
              {query ? "검색 결과" : "전체 상품"}
            </span>
          )}
        </nav>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-[26px] font-black tracking-[-0.025em] text-[#1f1917] [overflow-wrap:anywhere]">
              {heading}
            </h1>
            <p className="mt-1 text-[14px] text-[#786b63]">
              상품 {total}개
            </p>
          </div>
        </div>

        <nav aria-label="상품 정렬" className="mt-4 flex justify-end gap-4 text-sm">
          {Object.entries({ latest: "최신순", priceAsc: "낮은 가격순", priceDesc: "높은 가격순" }).map(([key, label]) => (
            <Link key={key} href={href(1, key)} aria-current={sort === key ? "true" : undefined}
              className={sort === key ? "font-bold text-brand" : "text-foreground-muted"}>{label}</Link>
          ))}
        </nav>

        {activeGroup && (
          <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
            <Link
              href={buildListHref(activeGroup.category)}
              aria-current={!query ? "page" : undefined}
              className={`shrink-0 rounded-full border px-4 py-1.5 text-[13px] font-bold transition ${
                !query
                  ? "border-[#221915] bg-[#221915] text-white"
                  : "border-[#e3dbd4] bg-white text-[#5c4e46] hover:border-brand"
              }`}
            >
              전체
            </Link>
            {activeGroup.items.map((item) => {
              const isSelected = query === item.query;
              return (
                <Link
                  key={item.label}
                  href={buildListHref(activeGroup.category, item.query)}
                  aria-current={isSelected ? "page" : undefined}
                  className={`shrink-0 rounded-full border px-4 py-1.5 text-[13px] font-bold transition ${
                    isSelected
                      ? "border-[#221915] bg-[#221915] text-white"
                      : "border-[#e3dbd4] bg-white text-[#5c4e46] hover:border-brand"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        )}

        {tooLong ? (
          <p role="alert" className="py-12 text-center">검색어는 100자, 카테고리는 50자까지 입력해 주세요.</p>
        ) : items.length ? (
          <CatalogItems items={items} />
        ) : (
          <div className="mt-7 rounded-[12px] border border-surface-border bg-surface px-6 py-20 text-center">
            <p className="text-[16px] font-bold text-[#1f1917]">
              {activeSubItem || (activeGroup && !query)
                ? "아직 등록된 상품이 없어요."
                : "조건에 맞는 상품이 없어요."}
            </p>
            <p className="mt-1.5 text-[13px] text-[#786b63]">
              상품을 준비 중이에요. 다른 카테고리를 둘러보세요.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              {activeSubItem && (
                <Link
                  href={buildListHref(category)}
                  className="rounded-full bg-brand px-5 py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover"
                >
                  {category} 전체 보기
                </Link>
              )}
              <Link
                href="/"
                className="rounded-full border border-[#d9c7b8] bg-white px-5 py-2 text-[13px] font-bold text-brand transition hover:border-brand"
              >
                홈으로
              </Link>
            </div>
          </div>
        )}
        {(pages > 1 || page > 1) && (
          <nav aria-label="상품 페이지" className="mt-10 flex justify-center gap-6 text-sm">
            {page > 1 && <Link href={href(page > pages ? 1 : page - 1)}>{page > pages ? "첫 페이지" : "이전"}</Link>}
            {page <= pages && <span aria-current="page">{page} / {pages}</span>}
            {page < pages && <Link href={href(page + 1)}>다음</Link>}
          </nav>
        )}
      </main>

      <HomeFooter />
    </div>
  );
}
