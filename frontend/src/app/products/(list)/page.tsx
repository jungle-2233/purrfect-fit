import type { Metadata } from "next";
import { ListTransition } from "@/features/catalog/components/ListTransition";
import { ProductList } from "@/features/catalog/components/ProductList";
import type { Search } from "@/features/catalog/types";

export const metadata: Metadata = { title: "상품 목록 | 이렇개딱맞냥" };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  return <ListTransition><ProductList search={await searchParams} /></ListTransition>;
}
