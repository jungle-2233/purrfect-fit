import Link from "next/link";
import { ShopHeader } from "@/components/ShopHeader";
import { searchProducts } from "../catalog";
import type { Search } from "../types";
import { CategoryNav } from "./CategoryNav";
import { ProductGrid } from "./ProductGrid";

export function ProductList({ search }: { search: Search }) {
  const query = typeof search.q === "string" ? search.q.trim() : "";
  const category = typeof search.category === "string" ? search.category : "";
  const items = searchProducts(query, category);

  return (
    <>
      <ShopHeader query={query} />
      <CategoryNav active={category} query={query} />
      <main className="mx-auto w-full max-w-[1440px] px-6 py-10 xl:px-[120px]">
        <h1 className="mb-6 text-2xl font-black [overflow-wrap:anywhere]">
          {query && `‘${query}’ 검색 결과 · `}{category || "전체 상품"} {items.length}개
        </h1>
        {items.length ? <ProductGrid items={items} /> : (
          <div className="rounded-2xl bg-white py-20 text-center">
            <p className="mb-5">조건에 맞는 상품이 없어요.</p>
            <Link href="/products" className="font-bold text-safe underline">전체 상품 보기</Link>
          </div>
        )}
      </main>
    </>
  );
}
